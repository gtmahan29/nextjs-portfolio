import { yieldToMain } from "@/components/journey/scene-loading";
import * as THREE from "three";

// A lock contains more fibres than pixels at normal viewing distance. Bake
// their coverage and colour variation together, then filter at screen scale.
// Red is melanin variation, green picks out individual silver filaments.
function fibreTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d")!;
  let state = 683;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  // Fibres travel together in small tufts, separating and regrouping
  // several times. Blue stores the local tilt for the specular response.
  for (let group = 0; group < 52; group++) {
    const centre = (random()+random()-1)*215;
    const spread = Math.abs(centre)/215;
    const phase = random()*Math.PI*2;
    const wave = 9+random()*15;
    const size = 8+random()*20;
    const pigment = random();
    for (let i = 0; i < 13; i++) {
      const offset = (random()-.5)*size;
      const drift = random()*6.28;
      const tone = Math.round(14+105*pigment+133*random()**1.8);
      const grey = random() < .093 ? 255 : 0;
      const tilt = Math.round(255*random());
      ctx.strokeStyle = `rgba(${tone},${grey},${tilt},${.89-.45*spread})`;
      ctx.lineWidth = .86+random()*1.34;
      ctx.beginPath();
      for (let j = 0; j <= 128; j++) {
        const t = j/128;
        const x = 256+centre+offset*(1+.62*Math.sin(phase+t*18))
          + (10+spread*15)*Math.sin(phase+t*wave)
          + 7*Math.cos(phase*3+t*37)+4*Math.sin(drift+t*28)
          + 2.2*Math.sin(3*drift+t*55)+1.2*Math.sin(7*drift+t*93);
        ctx.lineTo(x, 1024*t);
      }
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  texture.flipY = false;
  return texture;
}

// Approximate the amount of light reaching each lock by sampling the
// density just outside it. Compute once in the rest pose so shade follows
// the moving lock without a per-frame shadow pass.
function exposure(scalp: number[][]) {
  const size = 44, scale = 6;
  const density = new Float32Array(size**3);
  const index = (x: number, y: number, z: number) =>
    Math.floor(size/2+x*scale)+size*(Math.floor(size/2+y*scale)+size*Math.floor(size/2+z*scale));
  for (const g of scalp) {
    for (let i = 5; i < g.length; i += 4) {
      const centre = index(g[i],g[i+1],g[i+2]);
      const segment = Math.hypot(g[i]-g[i-4],g[i+1]-g[i-3],g[i+2]-g[i-2]);
      density[centre] += segment*g[i+3];
    }
  }
  // Three separable five-tap passes. Two empty cells pad each border.
  let blurred = density;
  const near = Math.exp(-.68), far = Math.exp(-2.72);
  for (const stride of [1, size, size*size]) {
    const source = blurred;
    blurred = source.map((value, i) => {
      const n = Math.floor(i/stride)%size;
      if (n < 2 || n >= size-2) return 0;
      return value + near*(source[i-stride]+source[i+stride])
        + far*(source[i-2*stride]+source[i+2*stride]);
    });
  }
  const result: number[] = [];
  const outward = new THREE.Vector3();
  for (const g of scalp) {
    for (let i = 1; i < g.length; i += 4) {
      const x = g[i], y = g[i+1], z = g[i+2];
      outward.set(x, y-.08, z+.36).setLength(.16+g[i+3]);
      const shade = blurred[index(x+outward.x,y+outward.y,z+outward.z)];
      result.push(.39+.97*Math.exp(-4.6*shade));
    }
  }
  return result;
}

// Each Blender guide stores a strand type followed by (x,y,z,radius) samples.
// Transport a perpendicular frame along the guide so the hairs don't flip at bends.
export async function growHair(head: THREE.Object3D) {
  const guides: number[][] = JSON.parse(head.userData.groom);
  delete head.userData.groom;
  const position: number[] = [], axis: number[] = [], normal: number[] = [], info: number[] = [], indices: number[] = [];
  const frames: number[] = [], crossFrames: number[] = [];
  const scalp = guides.filter(g => g[0] >= 0);
  const light = exposure(scalp);
  const u = new THREE.Vector3(), tangent = new THREE.Vector3();
  guides.forEach((g, id) => {
    const start = position.length;
    u.set(0, 0, 1);
    for (let j = 1; j < g.length; j += 4) {
      const prev = Math.max(1, j - 4), next = Math.min(g.length - 4, j + 4);
      tangent.set(g[next]-g[prev], g[next+1]-g[prev+1], g[next+2]-g[prev+2]).normalize();
      if (Math.abs(u.dot(tangent)) > .9999) u.set(1, 0, 0);
      u.addScaledVector(tangent, -u.dot(tangent)).normalize();
      const index = position.length / 3;
      // Only add individual line segments where a flyaway can be seen.
      const visible = g[0] < 0 || (light[index] > .445 && j > .055*g.length && j < .997*g.length);
      if (j > 1 && visible) indices.push(index - 1, index);
      position.push(g[j], g[j+1], g[j+2]);
      normal.push(u.x, u.y, u.z);
      axis.push(tangent.x, tangent.y, tangent.z);
      // Keep brow and beard seed IDs stable when adding new scalp guides.
      const seedId = g[0] < 0 ? 272 + id - scalp.length : id;
      info.push(seedId, (j-1)/(g.length-5), g[j+3], g[0]);
    }
    if (g[0] < 0) return;
    // Average both axes of the moving frame near tight bends. The frame
    // shortens naturally there, avoiding a fold across the inside of a curl.
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    const pairs: THREE.Vector3[] = [];
    for (let i = start; i < position.length; i += 3) {
      pairs.push(a.fromArray(axis,i).cross(b.fromArray(normal,i)).clone());
    }
    for (let i = 0; i < pairs.length; i++) {
      a.setScalar(0);
      b.setScalar(0);
      for (let k = -4; k <= 4; k++) {
        const at = THREE.MathUtils.clamp(i+k,0,pairs.length-1);
        const weight = (5-Math.abs(k))/25;
        a.addScaledVector(u.fromArray(normal,start+at*3),weight);
        b.addScaledVector(pairs[at],weight);
      }
      frames.push(a.x,a.y,a.z);
      crossFrames.push(b.x,b.y,b.z);
    }
  });
  await yieldToMain();
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("axis", new THREE.Float32BufferAttribute(axis, 3));
  geometry.setAttribute("guide", new THREE.Float32BufferAttribute(info, 4));
  geometry.setIndex(indices);
  // The non-moving facial hair is stored after the scalp guides.
  const bend = scalp.map(() => new THREE.Vector3());
  // Neighbouring tips see the same gust with a small delay between curls.
  const phases = scalp.map((g,i) => {
    const j = 1 + 4*Math.floor(.79*(g.length-1)/4);
    return 1.37*g[j] + .74*g[j+1] + .65*g[j+2] + .32*Math.sin(i*2.4);
  });
  // Three outer sheets and an offset inner sheet follow each lock.
  // A texture keeps the per-lock motion within mobile vertex uniform limits.
  const offsets = new Float32Array(bend.length*4);
  const motion = new THREE.DataTexture(offsets, bend.length, 1, THREE.RGBAFormat, THREE.FloatType);
  function update(time: number) {
    for (let i = 0; i < bend.length; i++) bend[i].toArray(offsets, i*4);
    motion.needsUpdate = true;
    uniforms.time.value = time;
  }
  const cards = new THREE.InstancedBufferGeometry();
  const edges: number[] = [];
  const strip: number[] = [];
  const duplicate = (data: number[], size: number) => {
    const values = new Float32Array(edges.length*size);
    for (let i = 0; i < values.length/2; i++) {
      const j = Math.floor(i/size)*size*2 + i%size;
      values[j] = values[j+size] = data[i];
    }
    return new THREE.BufferAttribute(values, size);
  };
  for (let j = 0; j < info.length; j += 4) {
    if (info[j+3] < 0) break;
    edges.push(-1,1);
    const i = j/2;
    if (info[j+1] > 0) strip.push(i-2,i-1,i, i,i-1,i+1);
  }
  cards.setAttribute("edge", new THREE.Float32BufferAttribute(edges, 1));
  cards.setAttribute("position", duplicate(position,3));
  cards.setAttribute("normal", duplicate(frames,3));
  cards.setAttribute("binormal", duplicate(crossFrames,3));
  cards.setAttribute("axis", duplicate(axis,3));
  cards.setAttribute("guide", duplicate(info,4));
  cards.setAttribute("exposure", duplicate(light,1));
  cards.setIndex(strip);
  cards.instanceCount = 4;
  await yieldToMain();
  const fibres = fibreTexture();
  const shared = `
      attribute vec3 axis;
      attribute vec4 guide;
      uniform sampler2D motion;
      uniform float time;
      vec4 random4(float seed) {
        vec4 p = fract(seed * vec4(.1031, .1030, .0973, .1099));
        p += dot(p, p.wzxy + 33.33);
        return fract((p.xxyz + p.yzzw) * p.zywx);
      }
      vec3 comb(vec3 pos, float looseness) {
        vec3 drift = texelFetch(motion, ivec2(int(guide.x),0), 0).xyz;
        // The hooked tip moves as a unit beyond the lowest bend.
        float freeEnd = step(1.5,guide.w);
        float weight = mix(guide.y*guide.y*(1.-.11*smoothstep(.78,.97,guide.y)), .78*smoothstep(.06,.766,guide.y), freeEnd)*looseness;
        pos += drift * weight;
        pos.xz += vec2(pos.z, -pos.x) * drift.y * weight;
        float ear = length((vec2(abs(pos.x), pos.y) - vec2(1.50, -.537)) / vec2(.47, .522));
        pos.z -= (1. - smoothstep(.62, 1.79, ear)) * max(0., pos.z + .28);
        // Ease the uppermost wisps over the dome instead of projecting
        // narrow corners of the cards above the silhouette.
        float cap = 2.093 + .078*sin(5.*pos.x) - .032*pos.z*pos.z;
        float lift = max(0., pos.y-cap);
        pos.y -= (1.-.649*freeEnd)*lift*lift/(lift+.228);
        pos.y += (.112-.068*freeEnd)*smoothstep(1.47,2.1,pos.y)*(1.-smoothstep(.15,1.26,abs(pos.x)));
        // Sweep high front locks back across the crown so their edges
        // still describe a continuous arc when seen in profile.
        vec2 arc = vec2(pos.y-.25,pos.z+.17);
        float radius = length(arc);
        float above = max(0.,radius-1.942);
        float roll = smoothstep(1.08,1.626,pos.y)*smoothstep(.07,.761,pos.z);
        pos.yz -= roll * vec2(.65,1.28)*arc/max(radius,.01) * above*above/(above+.238);
        return pos;
      }
  `;
  const uniforms = { motion: { value: motion }, time: { value: 0 } };
  const locks = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, fibres: { value: fibres } },
    side: THREE.DoubleSide,
    transparent: true,
    forceSinglePass: true,
    vertexShader: shared + `
      attribute float edge;
      attribute float exposure;
      attribute vec3 binormal;
      varying vec2 coord;
      varying vec4 lighting;
      varying vec3 accents;
      varying float hairline;
      void main() {
        float layer = mod(float(gl_InstanceID)+3.,4.);
        float lining = step(2.5,layer);
        vec4 seed = random4(guide.x+8.);
        vec4 sheet = random4(guide.x*11.+layer+33.);
        float t = guide.y;
        float twist = seed.x*6.283 + layer*1.047 + (seed.y-.5)*t*2.7 + .13*sin(11.*t+seed.z*6.);
        vec3 span = normal*cos(twist) + binormal*sin(twist);
        vec3 across = binormal*cos(twist)-normal*sin(twist);
        float shift = .391*sin(12.*t+sheet.z*6.283)+.115*sin(26.*t+sheet.x*6.28);
        vec3 offset = span * (edge*(1.179+.161*sin(15.*t+sheet.w*6.28))+shift) + across*(.29*(layer-1.)+.25*sin(14.*t+sheet.x*6.28));
        vec3 root = normalize(position + vec3(0.,0.,.36));
        vec3 inside = -root*.85 + (layer-3.18)*(binormal*dot(normal,root)-normal*dot(binormal,root))*1.13;
        // Taper the width through tight bends and near the part.
        float crown = smoothstep(1.59,2.01,position.y);
        float roots = smoothstep(.56,.96,position.z)*smoothstep(.39,1.21,position.y);
        float growth = smoothstep(.12,.32,t);
        vec3 pos = comb(position + (offset+lining*inside)*guide.z*
            (1.-.188*crown)*(1.-.53*roots*(1.-growth)),1.);
        pos.y += .023*roots*(1.-growth);

        // Feather the cards where the fine roots emerge from the forehead.
        float x = min(abs(pos.x),1.15);
        float edgeY = 1.291-.65*x*x*x+.013*sin(x*11.);
        hairline = mix(1.,smoothstep(edgeY-.043,edgeY+.077,pos.y),
                       smoothstep(.33,.664,pos.z)*(1.-smoothstep(.78,.93,x))*(1.-smoothstep(.19,.331,t)));
        coord = vec2(.5+edge*.5, t);
        if (sheet.y < .5) coord.x = 1.-coord.x;
        if (sheet.z < .5) coord.y = 1.-coord.y;
        vec3 dir = normalMatrix * axis;
        vec3 outward = normalMatrix * normalize(pos+vec3(0.,.04,.36));
        vec3 relative = pos+vec3(0.,-.109,.31);
        float depth = smoothstep(1.392,2.201,length(relative));
        float key = max(0.,dot(outward, normalize(vec3(-.6,.68,.48))));
        float rim = smoothstep(.55, 1., dot(outward,normalize(vec3(.82,.58,-.12))));
        float halfDot = dot(dir,normalize(vec3(-.44,.55,1.)))+.062*(sheet.w-.5);
        lighting = vec4(depth,key,rim,halfDot);
        float silver = guide.w == 1. ? .86 : .031;
        silver *= .68+.32*smoothstep(-1.32,.42,pos.z);
        silver += .16*step(1.5,guide.w) + .149*step(2.5,guide.w);
        float temple = smoothstep(.38,.99,pos.z)*smoothstep(.26,.65,pos.y);
        silver = max(silver,temple*(.29+.71*smoothstep(-.29,.34,-pos.x)));
        // Catch individual silver fibres on the outside of the forelock.
        silver += .21*temple*smoothstep(1.43,1.81,pos.y)*smoothstep(.42,.91,depth);
        accents = vec3(silver, exposure*(.74+.34*seed.y+.14*sheet.x-.141*lining+.137*step(2.5,guide.w)), t);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos,1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D fibres;
      varying vec2 coord;
      varying vec4 lighting;
      varying vec3 accents;
      varying float hairline;
      void main() {
        vec4 texel = texture2D(fibres,coord);
        float section = 1.-abs(coord.x*2.-1.);
        float coverage = texel.a*smoothstep(.034,.49,section);
        coverage *= smoothstep(.024,.141,accents.z)*(1.-smoothstep(.817,1.,accents.z));
        // Solid inner fibres write depth before the feathered edges.
        #ifdef FINE
          if (coverage >= .51 || coverage < .056) discard;
        #else
          if (coverage < .51) discard;
        #endif
        float strand = texel.r;
        float depth = lighting.x, key = lighting.y, rim = lighting.z;
        float h = lighting.w+.61*(texel.b-.5)+.25*(strand-.44);
        float sheen = exp(-8.*h*h);
        float glint = exp(-38.*(h-.169)*(h-.169));
        float value = .017+.151*strand;
        float shadow = (.502+.608*depth)*(.773+.36*key)*accents.y;
        vec3 base = vec3(1.,.809,.748)*value;
        float shine = (.09*sheen+.143*glint)*(.29+.71*key)*(.097+1.16*strand);
        float silver = texel.g * accents.x * (.53 + .46*strand);
        vec3 tint = shadow*(base+vec3(.976,.953,.96)*shine+vec3(.846,.825,.81)*silver);
        tint += vec3(.051,.029,.019)*rim*depth*(.51+strand);
        float alpha = hairline;
        #ifdef FINE
          alpha *= smoothstep(.038,.612,coverage);
        #endif
        if (alpha < .019) discard;
        gl_FragColor = vec4(tint, alpha);
      }
    `,
  });
  const curls = new THREE.Mesh(cards,locks);
  head.add(curls);
  const scatter = new THREE.ShaderMaterial({
    uniforms: locks.uniforms,
    vertexShader: locks.vertexShader,
    fragmentShader: locks.fragmentShader,
    defines: { FINE: 1 },
    depthWrite: false,
    transparent: true,
    forceSinglePass: true,
    side: THREE.DoubleSide,
  });
  const ends = new THREE.Mesh(cards, scatter);
  ends.renderOrder = .25;
  head.add(ends);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: shared + `
      varying vec3 tint;
      varying float opacity;
      void main() {
        opacity = 1.;
        vec4 seed = random4(float(gl_InstanceID) + guide.x * 149. + 1.);
        float t = guide.y;
        float flyaway = smoothstep(.887, 1., seed.w);
        float phase = 6.283 * seed.x;
        if (guide.w < -1.5) {
          float a = phase + 1.31*t;
          vec3 radial = cos(a)*normal + sin(a)*cross(axis, normal);
          float r = guide.z*(.3+1.12*seed.z)+.007*sin(t*16.+phase);
          vec3 p = position + r * radial + axis*(seed.y-.5)*.081;
          p.x += (seed.y-.5)*.179*(1.-t);
          p.y += .017*sin(17.*t+phase)+.014;
          p.z += .029*sin(14.*t+6.28*seed.w);
          float strength = smoothstep(.225,.52,t+seed.w*.171);
          opacity = (.024 + .22*strength) * (.42+.57*seed.z);
          tint = vec3(.098,.071,.061)*(.87+seed.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
          if (seed.x > .52) gl_Position = vec4(2.,2.,2.,1.);
          return;
        }
        if (guide.w < 0.) {
          // Short facial hair. A curlier tip and uneven lengths soften the edges.
          float a = phase + 1.8 * (seed.y - .5) * t;
          vec3 radial = cos(a) * normal + sin(a) * cross(axis, normal);
          float beard = 1. - smoothstep(-.64, -.41, position.y);
          float r = guide.z * sqrt(seed.z) + (.004 + beard * .003) * sin(t * 16. + phase);
          r += beard * .005 * sin(t * 32. + 11. * seed.w);
          vec3 p = position + r * radial + axis * (seed.w - .5) * (.035 + .035 * beard) * (.82 + .28 * t);
          // Short oblique fibres break up the continuous edge of the brow.
          float brow = 1.-beard;
          float stroke = t*(18.+10.*seed.z)+phase;
          p.y += brow*(.009*sin(stroke)+.004*sin(2.42*stroke));
          p.z += brow*(.012*cos(stroke)+.01*seed.w);
          p.z -= beard * .038;
          p.y -= beard * .025;
          vec3 dir = normalMatrix * axis;
          float highlight = pow(max(0., 1. - pow(abs(dot(dir, normalize(vec3(-.5,.4,1.)))), 2.)), 9.);
          float level = (.048 + .141 * seed.y + .138 * highlight * seed.w) * (.66 + seed.z * .43);
          level += brow * (.041*sin(stroke)+.052*seed.z);
          tint = vec3(1.,.865,.81) * level;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
          if (seed.x > .179 - step(position.y,0.) * .107) gl_Position = vec4(2.,2.,2.,1.);
          return;
        }
        // Only the finest loose hairs need individual geometry. Their
        // coverage fades along the length and falls off towards the tips.
        if (seed.y > .73) {
          gl_Position = vec4(2.,2.,2.,1.);
          return;
        }
        float loose = step(1.5,guide.w);
        float wave = t*(12.+seed.z*13.)+phase;
        float a = phase + 2.74*(seed.w-.5)*t+.25*sin(wave)+.063*sin(wave*2.7);
        vec3 radial = cos(a)*normal + sin(a)*cross(axis,normal);
        float r = guide.z*(.48+1.09*seed.z+.47*flyaway+.184*loose)
                + (.025+.059*flyaway+.009*loose)*sin(wave)+.009*sin(53.*t+phase);
        vec3 pos = comb(position + radial*r*(1.-.158*smoothstep(1.64,2.1,position.y)), 1.+.118*flyaway);
        pos += radial*.012*t*t*sin(phase + time*4.);
        vec3 outward = normalMatrix*normalize(pos+vec3(0.,0.,.36));
        float rim = smoothstep(.51,.97,dot(outward,normalize(vec3(.82,.58,-.12))));
        float key = max(0.,dot(outward,normalize(vec3(-.6,.68,.48))));
        float angle = dot(normalMatrix*axis,normalize(vec3(-.44,.55,1.)))+.2*sin(wave+phase);
        float glint = exp(-12.*angle*angle);
        float grey = step(.883,seed.x) * (.41+.58*step(.5,guide.w)+.19*smoothstep(.59,1.15,pos.z));
        float diffuse = .017+.14*seed.y + .242*key*glint*seed.w;
        tint = vec3(1.,.834,.791)*diffuse + vec3(.645,.612,.588)*grey*(.46+.54*key)
                + vec3(.139,.082,.043)*rim;
        opacity = (.119+.239*seed.w+.007*loose)*smoothstep(.056,.208,t)*(1.-smoothstep(.74,1.,t));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos,1.);
      }
    `,
    fragmentShader: `
      varying vec3 tint;
      varying float opacity;
      void main() { gl_FragColor = vec4(tint, opacity); }
    `,
  });
  const hair = new THREE.LineSegments(geometry, material);
  hair.renderOrder = .5;
  head.add(hair);
  return { bend, phases, geometry, update, fibres, motion };
}


