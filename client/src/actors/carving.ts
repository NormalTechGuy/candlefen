import {
  BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, Group, Mesh,
  MeshLambertMaterial, Quaternion, Sphere, Vector3, Vector4,
} from 'three';

export type Point = [x: number, y: number, z: number];
// Sections from bottom to top. A tilted plane cuts a crooked hem or the brim of a hat.
type Section = [y: number, width: number, depth: number, x?: number, z?: number, tilt?: number];
const up = new Vector3(0, 1, 0);

/** Bake all the carvings of a moving part together, with a little dye variation by facet. */
export class Carving {
  private vertices: number[] = [];
  private colors: number[] = [];
  private color = new Color();
  private sections: { start: number; end: number; detail: boolean }[] = [];

  private face(a: Vector3, b: Vector3, c: Vector3, tone: number): void {
    this.vertices.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    const { r, g, b: blue } = this.color;
    for (let i = 0; i < 3; i++) this.colors.push(r * tone, g * tone, blue * tone);
  }

  shell(dye: number, sections: Section[], sides = 10, rotation?: Quaternion, origin?: Vector3): void {
    const start = this.vertices.length;
    this.color.setHex(dye);
    if (dye === 0xffffee) this.color.setRGB(5, 2.3, 0.45);
    let prior: Vector3[] | undefined;
    for (const section of sections) {
      const [y, width, depth, x = 0, z = 0, tilt = 0] = section;
      const ring = [];
      for (let i = 0; i < sides; i++) {
        const angle = (i + 0.5) * Math.PI * 2 / sides;
        const sin = Math.sin(angle);
        const v = new Vector3(x + width * sin, y + tilt * sin, z + depth * Math.cos(angle));
        if (rotation && origin) v.applyQuaternion(rotation).add(origin);
        ring.push(v);
      }
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const shade = 0.91 + (i * 7 % 5) * 0.04;
        if (prior) {
          this.face(prior[i]!, prior[j]!, ring[j]!, shade);
          this.face(prior[i]!, ring[j]!, ring[i]!, shade * 0.98);
        }
        if (i && j) {
          if (!prior) this.face(ring[0]!, ring[j]!, ring[i]!, 0.78);
          if (section === sections[sections.length - 1]) this.face(ring[0]!, ring[i]!, ring[j]!, 1.04);
        }
      }
      prior = ring;
    }
    const detail = sections.every(s => Math.max(s[1], s[2]) < 0.026) &&
      Math.abs(sections[0]![0] - sections[sections.length - 1]![0]) < 0.10;
    this.sections.push({ start, end: this.vertices.length, detail });
  }

  knob(dye: number, x: number, y: number, z: number, w: number, h: number, d: number, sides = 8): void {
    this.shell(dye, [
      [y - h, w * 0.4, d * 0.4, x, z], [y - h * 0.3, w, d, x, z],
      [y + h * 0.45, w * 0.95, d * 0.95, x, z], [y + h, w * 0.45, d * 0.45, x, z],
    ], w < 0.04 && d < 0.05 ? 5 : sides);
  }

  rod(dye: number, a: Point, b: Point, radius: number, end = radius, sides = 6): void {
    const delta = new Vector3(...b).sub(new Vector3(...a));
    const length = delta.length();
    this.shell(dye, [[0, radius, radius], [length, end, end]], Math.max(radius, end) < 0.021 ? 4 : sides,
      new Quaternion().setFromUnitVectors(up, delta.normalize()), new Vector3(...a));
  }

  /** Rigid skinning: a vertex is attached to exactly one pivot. Put the tiny
   * cuts and stitches last so the distant mesh is just a shorter draw range. */
  static assemble(parts: { shape: Carving; mirror: boolean }[], lamp: number) {
    const geometry = new BufferGeometry();
    const total = parts.reduce((sum, part) => sum + part.shape.vertices.length, 0);
    const pos = new Float32Array(total);
    const color = new Float32Array(total);
    const joints = new Uint8Array(total / 3);
    let offset = 0;
    let silhouette = 0;
    let lanternCount = 0;
    const order = [lamp];
    for (let i = 0; i < parts.length; i++) if (i !== lamp) order.push(i);
    for (const detail of [false, true]) {
      for (const joint of order) {
        if (detail && joint === lamp) continue;
        const { shape, mirror } = parts[joint]!;
        const begin = offset / 3;
        for (const section of shape.sections) {
          if ((section.detail && joint !== lamp) !== detail) continue;
          for (let i = section.start; i < section.end; i += 3) {
            // Reverse each triangle for the mirrored mitten.
            const v = mirror ? i + 6 - 2 * ((i - section.start) % 9) : i;
            pos[offset] = shape.vertices[v]! * (mirror ? -1 : 1);
            pos[offset + 1] = shape.vertices[v + 1]!;
            pos[offset + 2] = shape.vertices[v + 2]!;
            color[offset] = shape.colors[v]!;
            color[offset + 1] = shape.colors[v + 1]!;
            color[offset + 2] = shape.colors[v + 2]!;
            offset += 3;
          }
        }
        joints.fill(joint, begin, offset / 3);
        if (joint === lamp) lanternCount = offset / 3;
      }
      if (!detail) silhouette = offset / 3;
    }
    geometry.setAttribute('position', new BufferAttribute(pos, 3));
    geometry.setAttribute('color', new BufferAttribute(color, 3));
    geometry.setAttribute('joint', new BufferAttribute(joints, 1));
    geometry.computeVertexNormals();
    geometry.boundingSphere = new Sphere(new Vector3(0, 1.1, 0), 1.4);
    return { geometry, silhouette, lanternCount };
  }
  mesh(material: MeshLambertMaterial): Mesh<BufferGeometry, MeshLambertMaterial> {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.vertices, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    geometry.computeVertexNormals();
    return new Mesh(geometry, material);
  }
}

/** A single draw and one shared program, including the hanging lantern. */
export class Rig {
  private parts: { shape: Carving; mirror: boolean }[] = [];
  private nodes: Group[] = [];

  attach(shape: Carving, parent: Group, mirror = false) {
    const pivot = new Group();
    parent.add(pivot);
    this.parts.push({ shape, mirror });
    this.nodes.push(pivot);
    return pivot;
  }

  finish(lamp: Group) {
    const matrices = this.nodes.map(node => node.matrixWorld);
    const { geometry, silhouette, lanternCount } = Carving.assemble(this.parts, this.nodes.indexOf(lamp));
    const material = new MeshLambertMaterial({ vertexColors: true });
    const spill = new Vector4(0, 0, 0, 0);
    material.onBeforeCompile = shader => {
      shader.uniforms.pivots = { value: matrices };
      shader.uniforms.spill = { value: spill };
      shader.vertexShader = `attribute float joint; uniform mat4 pivots[${matrices.length}];\n` +
        shader.vertexShader.replace('#include <beginnormal_vertex>', `
          mat4 pivot = pivots[int(joint)];
          vec3 objectNormal = mat3(pivot) * normal;
        `).replace('#include <begin_vertex>', `
          vec3 transformed = (pivot * vec4(position, 1.)).xyz;
        `);
      shader.fragmentShader = 'uniform vec4 spill;\n' + shader.fragmentShader.replace('#include <opaque_fragment>', `
        if (spill.w > 0.) {
          vec3 delta = (viewMatrix * vec4(spill.xyz, 1.)).xyz + vViewPosition;
          float face = max(0., dot(normal, normalize(delta)));
          outgoingLight += diffuseColor.rgb * vec3(1., .49, .14) * face * spill.w / (.13 + dot(delta, delta));
        }
        if (vColor.r > 2.) outgoingLight = vColor.rgb;
        #include <opaque_fragment>`);
    };
    return { mesh: new Mesh(geometry, material), material, spill, silhouette, lanternCount };
  }
}
