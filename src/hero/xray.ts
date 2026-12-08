// The radiograph.
//
// A real radiograph records how much matter each ray crossed. We do the same:
// every surface is drawn twice-sided with additive blending, back faces adding
// their depth and front faces subtracting it, so each pixel ends up holding the
// thickness of material along its line of sight — bone in the red channel, soft
// tissue in green. The plate then develops that into an image with the
// Beer–Lambert law, exactly as film (or a flat-panel detector) would.
import * as THREE from 'three'

/** Depths are stored relative to the subject and scaled so half-floats keep their precision. */
const DEPTH_SCALE = 0.02

const thicknessFragment = /* glsl */ `
  uniform vec2 uChannel;
  varying float vDepth;
  varying float vDensity;
  void main() {
    float t = (gl_FrontFacing ? -vDepth : vDepth) * vDensity;
    gl_FragColor = vec4(t * uChannel, 0.0, 1.0);
  }
`

function thicknessMaterial(channel: [number, number], vertexShader: string, reference: { value: number }) {
  return new THREE.ShaderMaterial({
    uniforms: { uChannel: { value: new THREE.Vector2(...channel) }, uReference: reference },
    vertexShader,
    fragmentShader: thicknessFragment,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  })
}

const developFragment = /* glsl */ `
  precision highp float;
  uniform sampler2D tThickness;
  uniform vec2 uResolution;   // CSS px
  uniform vec2 uTexel;
  uniform vec2 uCenter;       // CSS px, origin top-left
  uniform vec2 uHalf;         // half-size of the imaging window, CSS px
  uniform float uRadius;
  uniform float uRotation;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uFlash;
  uniform float uSoftGain;   // how strongly soft tissue registers next to bone
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  // Beer–Lambert attenuation of the beam. Soft tissue is given a gentler shoulder than
  // bone so one exposure reads from the hoof to the thorax, as a processed DR image does.
  float exposure(vec2 uv) {
    vec2 t = max(texture2D(tThickness, uv).rg, 0.0) / ${DEPTH_SCALE.toFixed(4)};
    float bone = 1.0 - exp(-t.r * 0.25);
    float soft = pow(1.0 - exp(-t.g * 0.03), 0.6);
    return 1.0 - (1.0 - uSoftGain * soft) * (1.0 - bone);
  }

  void main() {
    vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uResolution - uCenter;
    float c = cos(uRotation), s = sin(uRotation);
    vec2 q = vec2(c * px.x + s * px.y, -s * px.x + c * px.y);
    vec2 d = abs(q) - uHalf + uRadius;
    float sd = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - uRadius;
    float mask = 1.0 - smoothstep(-0.75, 0.75, sd);
    if (mask <= 0.0) discard;

    // develop, with a touch of the edge enhancement every DR console applies
    float v = exposure(vUv);
    float blur = 0.25 * (exposure(vUv + vec2(uTexel.x, 0.0) * 2.0) + exposure(vUv - vec2(uTexel.x, 0.0) * 2.0)
                       + exposure(vUv + vec2(0.0, uTexel.y) * 2.0) + exposure(vUv - vec2(0.0, uTexel.y) * 2.0));
    v = clamp(v + (v - blur) * 0.85, 0.0, 1.0);

    // the neutral greys of a clinical radiograph, on the faintly blue base of film
    vec3 air = vec3(0.012, 0.017, 0.024);
    vec3 soft = vec3(0.150, 0.180, 0.210);
    vec3 bone = vec3(0.600, 0.650, 0.690);
    vec3 dense = vec3(0.965, 0.980, 0.995);
    vec3 col = mix(air, soft, smoothstep(0.0, 0.30, v));
    col = mix(col, bone, smoothstep(0.22, 0.62, v));
    col = mix(col, dense, smoothstep(0.55, 0.97, v));

    // detector grain, vignette and a faint collimator grid
    vec2 n = q / uHalf;
    col += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.045;
    col *= 1.0 - 0.34 * dot(n, n) * dot(n, n);
    vec2 g = abs(fract(q / 40.0 + 0.5) - 0.5) * 40.0;
    col += vec3(0.45, 0.55, 0.62) * (1.0 - smoothstep(0.0, 1.0, min(g.x, g.y))) * 0.03;
    col += vec3(0.9, 0.95, 1.0) * uFlash;

    gl_FragColor = vec4(col, mask * uOpacity);
  }
`

export interface PlateRect { x: number; y: number; halfW: number; halfH: number; radius: number; rotation: number; opacity: number; flash: number }

export class Radiograph {
  readonly scene = new THREE.Scene()
  /** Shared by every thickness material: view-space depth of the subject. */
  readonly reference = { value: 0 }
  readonly bone: THREE.ShaderMaterial
  readonly tissue: THREE.ShaderMaterial

  private readonly target: THREE.WebGLRenderTarget
  private readonly develop: THREE.ShaderMaterial
  private readonly quad: THREE.Mesh
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly size = new THREE.Vector2(1, 1)
  private pixelRatio = 1
  private readonly clearColor = new THREE.Color()

  constructor() {
    this.bone = thicknessMaterial([1, 0], /* glsl */ `
      attribute float density;
      uniform float uReference;
      varying float vDepth;
      varying float vDensity;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDepth = (-mv.z - uReference) * ${DEPTH_SCALE.toFixed(4)};
        vDensity = density;
        gl_Position = projectionMatrix * mv;
      }
    `, this.reference)
    // the skin uses three's own morph-target chunks so it deforms exactly like the visible horse
    this.tissue = thicknessMaterial([0, 1], /* glsl */ `
      uniform float uReference;
      varying float vDepth;
      varying float vDensity;
      #include <common>
      #include <morphtarget_pars_vertex>
      void main() {
        #include <begin_vertex>
        #include <morphinstance_vertex>
        #include <morphtarget_vertex>
        #include <project_vertex>
        vDepth = (-mvPosition.z - uReference) * ${DEPTH_SCALE.toFixed(4)};
        vDensity = 1.0;
      }
    `, this.reference)

    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, samples: 4,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    })
    this.develop = new THREE.ShaderMaterial({
      uniforms: {
        tThickness: { value: this.target.texture },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uTexel: { value: new THREE.Vector2(1, 1) },
        uCenter: { value: new THREE.Vector2() },
        uHalf: { value: new THREE.Vector2(100, 80) },
        uRadius: { value: 8 },
        uRotation: { value: 0 },
        uTime: { value: 0 },
        uOpacity: { value: 1 },
        uFlash: { value: 0 },
        uSoftGain: { value: 0.6 },
      },
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: developFragment,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    })
    // a single oversized triangle covers the screen without a diagonal seam
    const tri = new THREE.BufferGeometry()
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2))
    this.quad = new THREE.Mesh(tri, this.develop)
    this.quad.frustumCulled = false
  }

  setSize(width: number, height: number, pixelRatio: number) {
    this.size.set(width, height)
    this.pixelRatio = pixelRatio
    this.target.setSize(Math.round(width * pixelRatio), Math.round(height * pixelRatio))
    this.develop.uniforms.uResolution.value.set(width, height)
    this.develop.uniforms.uTexel.value.set(1 / (width * pixelRatio), 1 / (height * pixelRatio))
  }

  /**
   * Expose the plate. Unless `hold` is set, only the patch of the detector under
   * the plate is re-exposed; while held, the last full exposure stays on screen.
   */
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera, plate: PlateRect, time: number, expose: 'window' | 'full' | 'hold') {
    if (plate.opacity <= 0.001) return
    const { target, pixelRatio, size } = this
    if (expose !== 'hold') {
      if (expose === 'window') {
        const reach = Math.hypot(plate.halfW, plate.halfH) + 4
        target.scissor.set((plate.x - reach) * pixelRatio, (size.y - plate.y - reach) * pixelRatio, reach * 2 * pixelRatio, reach * 2 * pixelRatio)
        target.scissorTest = true
      } else {
        target.scissorTest = false
      }
      const autoClear = renderer.autoClear
      const clearAlpha = renderer.getClearAlpha()
      renderer.getClearColor(this.clearColor)
      renderer.setRenderTarget(target)
      renderer.setClearColor(0x000000, 0)
      renderer.autoClear = true
      renderer.render(this.scene, camera)
      renderer.setRenderTarget(null)
      renderer.setClearColor(this.clearColor, clearAlpha)
      renderer.autoClear = autoClear
    }
    const u = this.develop.uniforms
    u.uCenter.value.set(plate.x, plate.y)
    u.uHalf.value.set(plate.halfW, plate.halfH)
    u.uRadius.value = plate.radius
    u.uRotation.value = plate.rotation
    u.uOpacity.value = plate.opacity
    u.uFlash.value = plate.flash
    u.uTime.value = time
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    renderer.render(this.quad, this.quadCamera)
    renderer.autoClear = autoClear
  }

  dispose() {
    this.target.dispose()
    this.bone.dispose()
    this.tissue.dispose()
    this.develop.dispose()
    this.quad.geometry.dispose()
  }
}
