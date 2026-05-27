

function deg2rad(angle) {
    return angle * Math.PI / 180;
}

// p: an array of xyz vertex coords
// t: an array of uv tex coords
function Vertex(p,t)
{
    this.p = p;
    this.t = t;
    this.normal = [];
    this.triangles = [];
}

function Triangle(v0, v1, v2)
{
    this.v0 = v0;
    this.v1 = v1;
    this.v2 = v2;
    this.normal = [];
    this.tangent = [];
}

// Model Constructor function
function Model(name) {
    this.name = name;
    this.iVertexBuffer = gl.createBuffer();
    this.iTexCoordsBuffer = gl.createBuffer();
    this.iIndexBuffer = gl.createBuffer();
    this.count = 0;

    // Identifier of a diffuse texture
    this.idTextureDiffuse  = -1;

    this.BufferData = function(vertices, indices, texCoords) {

        gl.bindBuffer(gl.ARRAY_BUFFER, this.iVertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

        gl.bindBuffer(gl.ARRAY_BUFFER, this.iTexCoordsBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, texCoords, gl.STATIC_DRAW);

        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iIndexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

        this.count = indices.length;
    }

    this.Draw = function() {
        
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.idTextureDiffuse);

        gl.bindBuffer(gl.ARRAY_BUFFER, this.iVertexBuffer);
        gl.vertexAttribPointer(shProgram.iAttribVertex, 3, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(shProgram.iAttribVertex);

        gl.bindBuffer(gl.ARRAY_BUFFER, this.iTexCoordsBuffer);
        gl.vertexAttribPointer(shProgram.iAttribTexCoords, 2, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(shProgram.iAttribTexCoords);

        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.iIndexBuffer);

        //gl.drawArrays(gl.LINE_STRIP, 0, this.count);
        gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }

    this.DrawWireframe = function() {

        for (let p=0; p<this.count; p+=3)                    // offset in bytes (UNSIGNED_SHORT is two bytes)
            gl.drawElements(gl.LINE_LOOP, 3, gl.UNSIGNED_SHORT, p*2);
    }
}

// Original parametric surface for PA#1 (taken to the VGGI module): a conic-spiral sea shell.
//
//   u in [0,1] -> theta = 2*PI*turns*u    (winds `turns` times along the spiral; OPEN in u)
//   v in [0,1] -> phi   = 2*PI*v           (tube cross-section circle; CLOSED, last wraps to first)
//
//   spiralR(u) = A*u    distance of the tube centre from the central axis (grows linearly)
//   tubeR(u)   = B*u    radius of the tube cross-section            (grows linearly)
//   height(u)  = H*u    climb along the z axis
//
//   x(u,v) = (spiralR + tubeR*cos(phi)) * cos(theta)
//   y(u,v) = (spiralR + tubeR*cos(phi)) * sin(theta)
//   z(u,v) =  height  + tubeR*sin(phi)
//
// Because spiralR > tubeR everywhere (A > B), the tube never crosses the axis, so the
// mesh is clean. Afterwards the mesh is shifted so its centroid sits at the origin; the
// trackball rotates about the origin, hence the shell rotates about its centre of mass.
function CreateSurfaceData(data)
{
    const turns = 4;        // number of spiral revolutions
    const A     = 1.1;      // spiral growth  (max distance of tube centre from axis)
    const B     = 0.42;     // tube growth    (max tube radius)
    const H     = 1.5;      // total climb along z
    const numU  = 120;      // samples along the spiral
    const numV  = 36;       // samples around the tube

    const vertCount    = numU * numV;
    const verticesF32  = new Float32Array(vertCount * 3);
    const texcoordsF32 = new Float32Array(vertCount * 2);

    let cx = 0, cy = 0, cz = 0;

    for (let i = 0; i < numU; i++) {
        const u       = i / (numU - 1);
        const theta   = 2 * Math.PI * turns * u;
        const spiralR = A * u;
        const tubeR   = B * u;
        const height  = H * u;
        const cosT = Math.cos(theta), sinT = Math.sin(theta);

        for (let j = 0; j < numV; j++) {
            const v    = j / numV;
            const phi  = 2 * Math.PI * v;
            const ring = spiralR + tubeR * Math.cos(phi);

            const x = ring * cosT;
            const y = ring * sinT;
            const z = height + tubeR * Math.sin(phi);

            const idx = (i * numV + j) * 3;
            verticesF32[idx + 0] = x;
            verticesF32[idx + 1] = y;
            verticesF32[idx + 2] = z;
            cx += x; cy += y; cz += z;

            const tIdx = (i * numV + j) * 2;
            texcoordsF32[tIdx + 0] = u;
            texcoordsF32[tIdx + 1] = v;
        }
    }

    // Re-centre the mesh on its centre of mass (mean of the vertex positions).
    cx /= vertCount; cy /= vertCount; cz /= vertCount;
    for (let k = 0; k < vertCount; k++) {
        verticesF32[k * 3 + 0] -= cx;
        verticesF32[k * 3 + 1] -= cy;
        verticesF32[k * 3 + 2] -= cz;
    }

    // Two triangles per quad. The tube (v) is closed -> wrap jn; the spiral (u) stays open.
    const quadCount  = (numU - 1) * numV;
    const indicesU16 = new Uint16Array(quadCount * 6);
    let w = 0;
    for (let i = 0; i < numU - 1; i++) {
        for (let j = 0; j < numV; j++) {
            const jn =  (j + 1) % numV;
            const i0 =  i      * numV + j;
            const i1 =  i      * numV + jn;
            const i2 = (i + 1) * numV + j;
            const i3 = (i + 1) * numV + jn;

            indicesU16[w++] = i0; indicesU16[w++] = i2; indicesU16[w++] = i1;
            indicesU16[w++] = i1; indicesU16[w++] = i2; indicesU16[w++] = i3;
        }
    }

    data.verticesF32  = verticesF32;
    data.texcoordsF32 = texcoordsF32;
    data.indicesU16   = indicesU16;
}