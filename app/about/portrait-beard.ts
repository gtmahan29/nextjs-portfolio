import * as THREE from "three";

// Grow short, individually rooted hairs on the same cross sections as the Blender head.
// Sample the whole jaw by angle, including the surface that disappears behind the ears.
export function growBeard(head: THREE.Object3D) {
  const profile: number[][] = JSON.parse(head.userData.profile);
  delete head.userData.profile;
  const points: number[] = [], colors: number[] = [], indices: number[] = [];
  let seed = 193;
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const { cos, sin, exp } = Math;
  const { lerp, smoothstep } = THREE.MathUtils;

  function strand(x: number, y: number, z: number, dx: number, dy: number, dz: number) {
    const light = .053 + .116 * random() + (random() < .027 ? .135 : 0);
    const phase = random() * 6.28, curl = .001 + random() * .006;
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      const i = points.length / 3;
      if (k) indices.push(i - 1, i);
      const wave = phase + 8 * t;
      points.push(x + t * dx + curl * sin(wave), y + dy * t, z + dz * t + curl * cos(wave));
      const l = light * (.73 + .33 * t + .17 * sin(wave));
      colors.push(l, l * .855, l * .79);
    }
  }

  for (let i = 0; i < 28500; i++) {
    const side = i % 2 ? 1 : -1;
    const atTemple = i >= 23800;
    const y = atTemple ? random() * 1.245 - .74 : random() * 1.77 - 1.452;
    let j = 1;
    while (profile[j][0] < y) j++;
    const a = profile[j-1], b = profile[j];
    const t = (y-a[0])/(b[0]-a[0]);
    const w = lerp(a[1],b[1],t), center = lerp(a[2],b[2],t), d = lerp(a[3],b[3],t);
    const angle = atTemple ? 1.078 + random() * .46 : random() * 1.735;
    const x = w * sin(angle), z = center + d * cos(angle);
    const edge = -1.313 + .486 * x * x;
    const cheek = smoothstep(edge - y, -.15, .235);
    const jaw = smoothstep(-y, .805, 1.28);
    const temple = smoothstep(angle, 1.02, 1.23) * (1 - smoothstep(angle, 1.44, 1.66));
    const chin = exp(-((x/.144)**2)) * (1 - smoothstep(y, -.986, -.891));
    const join = exp(-(((x-.502+.105*(y+.8))/.058)**2)) * (1 - smoothstep(y, -.753, -.653));
    const density = Math.max(cheek * (.184 + .482 * jaw), temple, chin, join * .63);
    if (random() > density || (y < -1.35 && angle > 1.42)) continue;
    const tuft = exp(-((x/.277)**2)) * smoothstep(-y, 1.14, 1.39);
    const length = (atTemple ? .114 : .043 + .069 * random()) * (.54 + .3 * density + tuft * .75);
    const depth = (.009 + .033 * random()) * density + tuft * .047;
    strand(side * (x - .004 * sin(angle)), y, z - .004 * cos(angle),
      side * (depth * sin(angle) - length * (.17 + .223 * random()) * smoothstep(-y,.42,.76)),
      -length, depth * cos(angle) - length * smoothstep(-y,1.21,1.45) * .54);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    vertexColors: true,
    vertexShader: `
      varying vec3 tint;
      void main() {
        tint = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }
    `,
    fragmentShader: `
      varying vec3 tint;
      void main() { gl_FragColor = vec4(tint,1.); }
    `,
  });
  head.add(new THREE.LineSegments(geo,material));
}
