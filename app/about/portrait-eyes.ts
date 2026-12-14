import { fitLids } from "./portrait-skin";
import * as THREE from "three";

type Surface = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const { damp, smoothstep } = THREE.MathUtils;

function fitEye(head: THREE.Object3D, side: number) {
  const globe = head.getObjectByName(side < 0 ? "EyeL" : "EyeR") as Surface;
  const socket = new THREE.Group();
  socket.name = globe.name + " socket";
  // Rotate the unit globe *inside* the scaled socket. A slight shear follows
  // the curvature of the cheek without splaying the two pupils outwards.
  socket.matrixAutoUpdate = false;
  socket.matrix.makeScale(globe.scale.x, globe.scale.y, globe.scale.z);
  socket.matrix.elements[2] = -side * .305 * globe.scale.x;
  socket.matrix.setPosition(globe.position);
  head.add(socket);
  globe.position.setScalar(0);
  globe.scale.setScalar(1);
  socket.add(globe);

  const pupil = { value: .531 };
  const closure = { value: 0 };
  globe.material.side = THREE.FrontSide;
  globe.material.onBeforeCompile = shader => {
    shader.uniforms.pupil = pupil;
    shader.uniforms.closure = closure;
    shader.uniforms.eyeSide = { value: side };
    shader.uniforms.eyeTurn = { value: globe.matrix };
    shader.vertexShader = "varying vec3 eye;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\neye = position;"
    );
    shader.fragmentShader = "varying vec3 eye;\nuniform float pupil, closure, eyeSide;\nuniform mat4 eyeTurn;\n" + shader.fragmentShader.replace("#include <color_fragment>", `
      // Pigment in globe space turns with the eye. A dark outer ring surrounds
      // fine radial fibres, a warmer inner iris and a gently dilating pupil.
      vec3 p = normalize(eye);
      float r = length(p.xy);
      float phi = atan(p.y,p.x);
      float fibres = .05*sin(69.*phi+7.*r) + .038*sin(112.*phi-3.*r) + .041*sin(39.*phi);
      // A wide, dark coffee iris catches the warm bounce below the pupil.
      float bounce = smoothstep(-.16,.71,-p.y+.11*p.x);
      vec3 iris = mix(vec3(.008,.003,.002),vec3(.09,.032,.011),bounce);
      iris *= (1.+fibres)*(1.-.75*smoothstep(.53,.694,r));
      vec3 color = mix(vec3(.003,.0014,.001),iris,smoothstep(pupil-.028,pupil+.032,r));
      color = mix(color,vec3(.003,.0014,.001),smoothstep(.58,.657,r));
      vec2 orbit = (eyeTurn * vec4(p,0.)).xy * vec2(.397,.388);
      float u = orbit.x * eyeSide / .346;
      float arch = pow(max(0.,1.-u*u),.515);
      float dy = orbit.y - .013*u;
      float top = max(0.,mix(.302,-.054,closure)*arch - dy);
      float bottom = max(0.,dy - mix(-.276,-.054,closure)*arch);
      float shadow = (1.-.91*exp(-top*9.5)) * (1.-.61*exp(-bottom*24.));
      vec3 sclera = mix(vec3(.768,.674,.588),vec3(.576,.442,.34),smoothstep(.43,.998,abs(u)));
      diffuseColor.rgb = mix(color,sclera,smoothstep(.647,.677,r))*shadow;
    `);
  };
  globe.material.roughness = .71;

  // A second pass on the cornea keeps the softbox visible through dark tint.
  // Opaque eyelids depth-test it out when the character blinks.
  const reflection = new THREE.Mesh(globe.geometry, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec3 surface;
      void main() {
        surface = mix(position, normalize(mat3(modelViewMatrix)*position),.62);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position*1.004,1.);
      }
    `,
    fragmentShader: `
      varying vec3 surface;
      void main() {
        vec2 n = normalize(surface).xy;
        float softbox = 1.-smoothstep(.128,.155,distance(n,vec2(-.318,.302)));
        float fill = 1.-smoothstep(.009,.051,distance(n,vec2(-.067,.357)));
        gl_FragColor = vec4(1.,.981,.962,(.98*softbox+.29*fill)*smoothstep(.11,.38,surface.z));
      }
    `,
  }));
  reflection.renderOrder = 2;
  globe.add(reflection);

  return (time: number, x: number, y: number, shut = 0) => {
    closure.value = shut;
    pupil.value = .505 + .018 * Math.sin(time*1.7);
    globe.rotation.set(y, x - side*.027, 0, "YXZ");
  };
}

function tintGlasses(glass: Surface) {
  glass.renderOrder = 1;
  glass.material.transparent = true;
  glass.material.depthWrite = false;
  glass.material.side = THREE.FrontSide;
  glass.material.onBeforeCompile = shader => {
    shader.vertexShader = "varying vec3 lensPos;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\nlensPos = position;"
    );
    shader.fragmentShader = "varying vec3 lensPos;\n" + shader.fragmentShader.replace("#include <opaque_fragment>", `
      vec2 panel = vec2(lensPos.x-.39*lensPos.y, lensPos.y);
      float glint = (1.-smoothstep(.055,.086,abs(panel.x+.998))) * (1.-smoothstep(.071,.098,abs(panel.y-.221)));
      float edge = 1.-abs(normal.z);
      float shade = smoothstep(-.32,.37,lensPos.y);
      outgoingLight = mix(vec3(.007,.003,.0019), vec3(.005,.002,.0017), shade);
      outgoingLight += vec3(.31,.245,.212)*glint + outgoingLight*.13;
      diffuseColor.a = clamp(.642 + .102*shade + .21*edge + .17*glint,0.,.97);
      #include <opaque_fragment>
    `);
  };
}

export function createEyes(head: THREE.Object3D) {
  const { lids, shade } = fitLids(head);
  const left = fitEye(head, -1), right = fitEye(head, 1);
  const lenses = head.getObjectByName("Espresso") as Surface;
  const frame = head.getObjectByName("Titanium")!;
  tintGlasses(lenses);
  let blink = 2.85, wink = -1, x = 0, y = 0;
  let nextGlance = 1.8, glanceX = 0, glanceY = 0;

  return {
    glasses(show: boolean) { lenses.visible = frame.visible = show; shade.value = Number(show); },
    wink(time: number) { wink = time; blink = time + 3.7; },
    update(time: number, dt: number, targetX: number, targetY: number, tracking: boolean, still: boolean) {
      // Rest the upper lid on the iris. Follow vertical gaze softly and
      // let the cheek of the open eye lift slightly during a wink.
      const relaxed = lenses.visible ? .044 : .146;
      if (still) {
        lids(relaxed, relaxed);
        left(0, 0, 0, relaxed);
        right(0, 0, 0, relaxed);
        return;
      }
      if (time > nextGlance) {
        glanceX = (Math.random() - .5) * .28;
        glanceY = (Math.random() - .5) * .14;
        nextGlance = time + 1.3 + Math.random() * 2.5;
      }
      x = damp(x, tracking ? targetX * .277 : glanceX, 15, dt);
      y = damp(y, tracking ? targetY * .211 : glanceY, 15, dt);
      const age = time - blink;
      const shut = smoothstep(age, 0, .093) * (1 - smoothstep(age, .121, .263));
      if (age > .27) blink = time + 2.6 + Math.random() * 3.4;
      const sinceWink = time - wink;
      const squeeze = smoothstep(sinceWink,0,.135) * (1 - smoothstep(sinceWink,.32,.54));
      const rest = Math.max(0, relaxed + .247*y + .012*Math.sin(2.2*time));
      const l = rest+(1-rest)*Math.max(shut,squeeze);
      const r = rest+(1-rest)*Math.max(shut,squeeze*.096);
      lids(l, r);
      left(time, x, y, l);
      right(time, x, y, r);
      return squeeze;
    },
  };
}
