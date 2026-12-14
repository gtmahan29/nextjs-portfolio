import * as THREE from "three";

type Surface = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

// Both margins belong to the face mesh. The intermediate targets keep them
// clear of the cornea as they slide over its curvature.
export function fitLids(head: THREE.Object3D) {
  const skin = head.getObjectByName("Skin") as Surface;
  const targets = skin.morphTargetDictionary!;
  const weights = skin.morphTargetInfluences!;
  const shade = { value: 1 };
  const blink = new THREE.Vector2();

  skin.material.onBeforeCompile = shader => {
    shader.uniforms.glassesShade = shade;
    shader.uniforms.blink = { value: blink };
    shader.vertexShader = "varying vec3 localPos;\n" + shader.vertexShader.replace(
      "#include <morphtarget_vertex>", "#include <morphtarget_vertex>\nlocalPos = transformed;"
    );
    shader.fragmentShader = "varying vec3 localPos;\nuniform vec2 blink;\nuniform float glassesShade;\n" + shader.fragmentShader.replace("#include <map_fragment>", `
      #include <map_fragment>
      float x = abs(localPos.x);
      float y = localPos.y;
      float z = localPos.z;
      float side = 1. - smoothstep(.44, .915, z);

      // Sample the pore detail at its native scale on the forehead and lids.
      // Keep the original nose, mouth and beard, with a soft transition on the cheeks.
      vec2 uv = abs(fract(localPos.xy * vec2(.64,1.18)+.47)-.5);
      vec3 detail = texture2D(map, (vec2(452.,300.) + uv * vec2(353.,194.)) / vec2(1086.,1448.)).rgb;
      float grain = dot(detail,vec3(.29,.57,.14));
      float blush = exp(-7.*(x-.75)*(x-.75)-13.*(y+.41)*(y+.41));
      float temple = smoothstep(.52,1.31,x);
      vec3 complexion = vec3(.982,.386,.168) * (.53 + .876 * grain);
      complexion *= 1.-vec3(.033,.185,.126)*blush;
      complexion *= 1.-vec3(.34,.44,.49)*temple;
      complexion *= 1.-.20*smoothstep(-.36,.98,localPos.x);
      float beard = smoothstep(-.088,.14,-1.289+.532*x*x-y);
      beard = max(beard,smoothstep(1.161,1.273,x));
      complexion = mix(complexion,vec3(.024,.014,.011),beard);

      float lower = -.13 - .32*smoothstep(.082,.216,x) - .065*temple;
      float top = .402 + .163*temple;
      float clean = smoothstep(lower-.243,lower,y) * (1.-smoothstep(top,top+.21,y));
      float brow = smoothstep(.405,.445,y) * (1.-smoothstep(.655,.76,y));
      brow *= (1.-smoothstep(.16,.54,diffuseColor.r))*smoothstep(.14,.225,x) * (1.-smoothstep(.874,1.055,x));
      diffuseColor.rgb = mix(diffuseColor.rgb,complexion,max(clean*(1.-brow),side));

      // Reconstruct the animated margin in head space. Its shadow and the
      // fine upper lashes follow the blink without changing the skin material.
      float u = (x-.542)/.346;
      float arch = pow(max(0.,1.-u*u),.515);
      float closed = localPos.x < 0. ? blink.x : blink.y;
      float dy = y-.036-.013*u;
      float upper = dy - mix(.302,-.054,closed)*arch;
      float lowerLid = -dy + mix(-.276,-.054,closed)*arch;
      float span = (1.-smoothstep(.935,1.042,abs(u)))*smoothstep(.5,.8,z);
      float orbit = exp(-.72*u*u-8.5*dy*dy) * smoothstep(.47,.84,z);
      float crease = exp(-1180.*(upper-.06)*(upper-.06))*span*(1.-closed);
      float bag = exp(-540.*(lowerLid-.057)*(lowerLid-.057))*span;
      diffuseColor.rgb *= 1.-vec3(.14,.28,.27)*orbit;
      diffuseColor.rgb *= 1.-(.182*crease+.086*bag);
      // Broad contact shadow beneath the rims, fading into the upper cheek.
      vec2 lens = abs(vec2(x-.614, y+.037)) / vec2(.52,.39);
      float shadow = 1.-smoothstep(.78,1.58,length(lens*lens));
      diffuseColor.rgb *= 1.-glassesShade*vec3(.29,.406,.437)*shadow*smoothstep(.57,1.03,z);
      float lash = (1.-smoothstep(.003,.017,abs(upper)))*span;
      float waterline = (1.-smoothstep(.0,.012,abs(lowerLid)))*span;
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.17,.043,.018),.56*waterline);
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.024,.007,.004),lash);
    `).replace("#include <opaque_fragment>", `
      outgoingLight = mix(diffuseColor.rgb, outgoingLight, .45 + .48 * side);
      #include <opaque_fragment>
    `);
  };

  function lids(left: number, right: number) {
    blink.set(left,right);
    weights[targets.HalfL] = 1 - Math.abs(2*left-1);
    weights[targets.HalfR] = 1 - Math.abs(2*right-1);
    weights[targets.BlinkL] = Math.max(0,2*left-1);
    weights[targets.BlinkR] = Math.max(0,2*right-1);
  }
  return { lids, shade };
}
