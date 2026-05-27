/* ar-shell.js - A-Frame component that builds the SAME surface as PA#1 (the
 * conic-spiral sea shell) and renders it as filled polygons with a wireframe
 * overlay. It reuses CreateSurfaceData() from Model.js (a pure function - no
 * WebGL needed) and wraps the result in a THREE.BufferGeometry. The entity is
 * attached as a child of the AR marker, so it appears aligned to the marker. */

AFRAME.registerComponent('shell-surface', {
  schema: {
    color:     { type: 'color',  default: '#3a86ff' },   // filled surface colour
    wireColor: { type: 'color',  default: '#dfefff' },   // wireframe colour
    scale:     { type: 'number', default: 0.35 }         // model size relative to the marker
  },

  init: function () {
    // Reuse the exact PA#1 surface generator (defined in Model.js).
    var data = {};
    CreateSurfaceData(data);

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.verticesF32, 3));
    geo.setAttribute('uv',       new THREE.BufferAttribute(data.texcoordsF32, 2));
    geo.setIndex(new THREE.BufferAttribute(data.indicesU16, 1));
    geo.computeVertexNormals();
    geo.computeBoundingBox();

    var group = new THREE.Group();

    // Filled surface.
    group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      color:     this.data.color,
      metalness: 0.1,
      roughness: 0.65,
      side:      THREE.DoubleSide,
      emissive:  new THREE.Color(this.data.color).multiplyScalar(0.18)  // never fully dark
    })));

    // Wireframe overlay (the PA#1 "wireframe over filled polygons" look).
    group.add(new THREE.LineSegments(
      new THREE.WireframeGeometry(geo),
      new THREE.LineBasicMaterial({ color: this.data.wireColor, transparent: true, opacity: 0.5 })
    ));

    // The shell axis is model +Z; rotate so it stands up out of the marker (+Z -> +Y),
    // scale it, and lift it so its base rests on the marker plane.
    var s = this.data.scale;
    group.scale.set(s, s, s);
    group.rotation.x = -Math.PI / 2;
    group.position.y = -geo.boundingBox.min.z * s;

    this.el.setObject3D('mesh', group);

    // Expose a little info for headless verification.
    window.__shellInfo = {
      vertices: data.verticesF32.length / 3,
      indices:  data.indicesU16.length
    };
  },

  remove: function () {
    this.el.removeObject3D('mesh');
  }
});
