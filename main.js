'use strict';

let gl;                         // The webgl context.
let surface;                    // A surface model
let surfaceWebCam;              // A substrate for webcam image
let shProgram;                  // A shader program
let spaceball;                  // A SimpleRotator object that lets the user rotate the view by mouse.
let stereoCam;                  // Object holding stereo camera and its parameters

let iTextureWebCam = null;

let video;

// --- PA#2: phone gyroscope orientation (Android "Sensor Server" over WebSocket) ---
let sensorSocket  = null;          // active WebSocket to the phone's Sensor Server
let sensorActive  = false;         // true while the socket is open and feeding orientation
let gyroMatrix    = m4.identity(); // running orientation from integrated gyro samples (column-major mat4)
let lastTimestamp = 0;             // time (seconds) of the previous gyro sample
const NS2S    = 1.0e-9;            // nanoseconds -> seconds
const EPSILON = 1.0e-9;            // guard against division by ~zero angular speed

// Constructor
function ShaderProgram(name, program) {

    this.name = name;
    this.prog = program;

    // Location of the vertex attribute variable in the shader program.
    this.iAttribVertex = -1;
    // Location of the texture coordinate attribute variable in the shader program.
    this.iAttribTexCoords = -1;
    // Location of the uniform specifying a color for the primitive.
    this.iColor = -1;
    // Location of the uniform matrix representing the combined transformation.
    this.iModelViewProjectionMatrix = -1;
    // Location of the uniform matrix representing the modelview transformation
    this.iModelViewMatrix = -1;
    // Location of the TMU0
    this.iTMU0 = -1;

    this.Use = function() {
        gl.useProgram(this.prog);
    }
}


/* Draws a colored cube, along with a set of coordinate axes.
 * (Note that the use of the above drawPrimitive function is not an efficient
 * way to draw with WebGL.  Here, the geometry is so simple that it doesn't matter.)
 */
function draw() { 
    gl.clearColor(0,0,0,1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.uniform1i(shProgram.iTMU0, 0);

    // PATH ZERO: DRAW THE WEBCAM AT THE ZERO-PARALLAX PLANE.
    // It is drawn once, in full colour, with depth writes disabled, so it behaves as a flat
    // background sitting at screen depth - identical for both eyes => zero parallax. The
    // stereo model is drawn afterwards and overdraws it in red / cyan.
    if (iTextureWebCam) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, iTextureWebCam);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);

        gl.uniformMatrix4fv(shProgram.iProjectionMatrix, false, m4.orthographic(0, 1, 0, 1, 8, 20));
        gl.uniformMatrix4fv(shProgram.iModelViewMatrix,  false, m4.identity());
        gl.uniform1i(shProgram.bUseTexture, 1);

        gl.depthMask(false);
        surfaceWebCam.idTextureDiffuse = iTextureWebCam;
        surfaceWebCam.Draw();
        gl.depthMask(true);
    }


    /* Orientation source: the phone gyroscope when connected, otherwise the mouse trackball. */
    let modelView = sensorActive ? gyroMatrix : spaceball.getViewMatrix();

    let rotateToPointZero = m4.axisRotation([0.707,0.707,0], 0.7);
    let translateToPointZero = m4.translation(0,0,-10);

    const colorPolygon = new Float32Array([0.5,0.5,0.5,1]);
    const colorEdge    = new Float32Array([1,1,1,1]);

    // The FIRST PASS (for the left eye)

    let matrLeftFrustum = stereoCam.calcLeftFrustum();
    gl.uniformMatrix4fv(shProgram.iProjectionMatrix, false, matrLeftFrustum);

    let translateLeftEye = m4. translation(stereoCam.eyeSeparation/2, 0, 0);

    let matAccum0 = m4.multiply(rotateToPointZero, modelView );
    let matAccum1 = m4.multiply(translateLeftEye, matAccum0 );
    let matAccum2 = m4.multiply(translateToPointZero, matAccum1 );
        
    gl.uniformMatrix4fv(shProgram.iModelViewMatrix, false, matAccum2 );

    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1,0);

    gl.uniform1i(shProgram.bUseTexture, 0 );
    
    gl.colorMask(true, false, false, true);
    gl.uniform4fv(shProgram.iColor, colorPolygon );
    surface.Draw();
    gl.uniform4fv(shProgram.iColor, colorEdge );
    surface.DrawWireframe();

    // The SECOND PASS (for the right eye)

    gl.clear(gl.DEPTH_BUFFER_BIT);

    let matrRightFrustum = stereoCam.calcRightFrustum();
    gl.uniformMatrix4fv(shProgram.iProjectionMatrix, false, matrRightFrustum);

    let translateRightEye = m4. translation(-stereoCam.eyeSeparation/2, 0, 0);

    matAccum0 = m4.multiply(rotateToPointZero, modelView );
    matAccum1 = m4.multiply(translateRightEye, matAccum0 );
    matAccum2 = m4.multiply(translateToPointZero, matAccum1 );

    gl.uniformMatrix4fv(shProgram.iModelViewMatrix, false, matAccum2 );

    gl.colorMask(false, true, true, true);
    gl.uniform4fv(shProgram.iColor, colorPolygon );
    surface.Draw();
    gl.uniform4fv(shProgram.iColor, colorEdge );
    surface.DrawWireframe();

    // RESET specific params to their default state

    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.colorMask(true, true, true, true);
}



/* Initialize the WebGL context. Called from init() */
function initGL() {
    let prog = createProgram( gl, vertexShaderSource, fragmentShaderSource );

    shProgram = new ShaderProgram('Basic', prog);
    shProgram.Use();

    shProgram.iAttribVertex              = gl.getAttribLocation(prog, "vertex");
    shProgram.iAttribTexCoords           = gl.getAttribLocation(prog, "tex");
    shProgram.iModelViewMatrix           = gl.getUniformLocation(prog, "ModelViewMatrix");
    shProgram.iProjectionMatrix          = gl.getUniformLocation(prog, "ProjectionMatrix");
    shProgram.iColor                     = gl.getUniformLocation(prog, "color");
    shProgram.bUseTexture                = gl.getUniformLocation(prog, "bUseTexture");
   
    shProgram.iTMU0                      = gl.getUniformLocation(prog, "iTMU0");

    let data = {};
    
    CreateSurfaceData(data)

    surface = new Model('Surface');
    surface.BufferData(data.verticesF32, data.indicesU16, data.texcoordsF32);

    surfaceWebCam = new Model('SurfaceWebCam');
    // A full-screen quad in [0,1]x[0,1] at z = -9, matching the orthographic box used in draw().
    // BufferData(vertices, indices, texCoords). Texture V is flipped so the image stays upright.
    surfaceWebCam.BufferData(
        new Float32Array([ 0,0,-9,   1,0,-9,   0,1,-9,   1,1,-9 ]),
        new Uint16Array ([ 0,1,2,    1,3,2 ]),
        new Float32Array([ 0,1,      1,1,      0,0,      1,0 ])
    );

    stereoCam = new StereoCamera(
        0.7,                                 // eye separation        (dm)
        14.0,                                // convergence distance  (dm)
        gl.canvas.width / gl.canvas.height,  // aspect ratio of the canvas
        deg2rad(23.0),                       // field of view along Y (radians)
        8.0,                                 // near clipping distance (dm)
        20.0                                 // far clipping distance  (dm)
    );

    surface.idTextureDiffuse  = LoadTexture();

    gl.enable(gl.DEPTH_TEST);
}


/* Creates a program for use in the WebGL context gl, and returns the
 * identifier for that program.  If an error occurs while compiling or
 * linking the program, an exception of type Error is thrown.  The error
 * string contains the compilation or linking error.  If no error occurs,
 * the program identifier is the return value of the function.
 * The second and third parameters are strings that contain the
 * source code for the vertex shader and for the fragment shader.
 */
function createProgram(gl, vShader, fShader) {
    let vsh = gl.createShader( gl.VERTEX_SHADER );
    gl.shaderSource(vsh,vShader);
    gl.compileShader(vsh);
    if ( ! gl.getShaderParameter(vsh, gl.COMPILE_STATUS) ) {
        throw new Error("Error in vertex shader:  " + gl.getShaderInfoLog(vsh));
     }
    let fsh = gl.createShader( gl.FRAGMENT_SHADER );
    gl.shaderSource(fsh, fShader);
    gl.compileShader(fsh);
    if ( ! gl.getShaderParameter(fsh, gl.COMPILE_STATUS) ) {
       throw new Error("Error in fragment shader:  " + gl.getShaderInfoLog(fsh));
    }
    let prog = gl.createProgram();
    gl.attachShader(prog,vsh);
    gl.attachShader(prog, fsh);
    gl.linkProgram(prog);
    if ( ! gl.getProgramParameter( prog, gl.LINK_STATUS) ) {
       throw new Error("Link error in program:  " + gl.getProgramInfoLog(prog));
    }
    return prog;
}


/**
 * initialization function that will be called when the page has loaded
 */
function init() {
    let canvas;
    try {
        canvas = document.getElementById("webglcanvas");
        gl = canvas.getContext("webgl");
        if ( ! gl ) {
            throw "Browser does not support WebGL";
        }
    }
    catch (e) {
        document.getElementById("canvas-holder").innerHTML =
            "<p>Sorry, could not get a WebGL graphics context.</p>";
        return;
    }
    try {
        initGL();  // initialize the WebGL graphics context
    }
    catch (e) {
        document.getElementById("canvas-holder").innerHTML =
            "<p>Sorry, could not initialize the WebGL graphics context: " + e + "</p>";
        return;
    }

    video = document.createElement('video');
    video.autoplay = true;

    // Connect to video stream
    let constraints = {video: true};
    navigator.mediaDevices.getUserMedia(constraints).then(function (stream) {
        video.srcObject = stream;

        let track = stream.getVideoTracks()[0];
        let settings = track.getSettings();

        video.oncanplay = function () {
            console.log("Video object is ready to render frames");
            iTextureWebCam = CreateWebCamTexture(settings.width, settings.height);
        };

        // Fired when the browser has metadata (width, height, duration, etc.)
        video.onloadedmetadata = function () {
            console.log("Video object metadata is loaded:", video.videoWidth, video.videoHeight);
            video.play();
        };
    })
    .catch(function(err) {
        console.log(err.name + ": " + err.message);
    }
    );

    spaceball = new TrackballRotator(canvas, draw, 0);

    // Continuous render loop: pulls the four sliders into the stereo camera and refreshes
    // the live webcam frame every animation tick.
    function animationLoop() {
        readControls();
        draw();
        requestAnimationFrame(animationLoop);
    }
    requestAnimationFrame(animationLoop);
}


/* Reads the four stereo-camera sliders from the page into the StereoCamera object and
 * updates the on-screen numeric read-outs. Called once per animation frame. */
function readControls() {
    if (!stereoCam) return;

    stereoCam.eyeSeparation        = parseFloat(document.getElementById('eyeSep').value);
    stereoCam.convergence          = parseFloat(document.getElementById('convergence').value);
    stereoCam.FOV                  = deg2rad(parseFloat(document.getElementById('fovDeg').value));
    stereoCam.nearClippingDistance = parseFloat(document.getElementById('nearClip').value);

    document.getElementById('eyeSepVal').textContent      = stereoCam.eyeSeparation.toFixed(2);
    document.getElementById('convergenceVal').textContent = stereoCam.convergence.toFixed(1);
    document.getElementById('fovVal').textContent         = document.getElementById('fovDeg').value;
    document.getElementById('nearVal').textContent        = stereoCam.nearClippingDistance.toFixed(1);
}


/* ============================================================================
 * PA#2 - Tangible interface: drive the surface orientation from the phone's
 * hardware GYROSCOPE, read from the Android "Sensor Server" app over a WebSocket.
 * ========================================================================== */

/* Build a COLUMN-MAJOR 4x4 rotation matrix from a unit quaternion (x, y, z, w).
 * Same layout the trackball produces, so it drops straight into the modelview. */
function quatToMat4(x, y, z, w) {
    const xx = x*x, yy = y*y, zz = z*z;
    const xy = x*y, xz = x*z, yz = y*z;
    const wx = w*x, wy = w*y, wz = w*z;

    const out = new Float32Array(16);
    out[0]  = 1 - 2*(yy + zz);   out[1]  =     2*(xy + wz);   out[2]  =     2*(xz - wy);   out[3]  = 0;
    out[4]  =     2*(xy - wz);   out[5]  = 1 - 2*(xx + zz);   out[6]  =     2*(yz + wx);   out[7]  = 0;
    out[8]  =     2*(xz + wy);   out[9]  =     2*(yz - wx);   out[10] = 1 - 2*(xx + yy);   out[11] = 0;
    out[12] = 0;                 out[13] = 0;                 out[14] = 0;                 out[15] = 1;
    return out;
}

/* Integrate one gyroscope sample into the running orientation matrix.
 * d.values = [wx, wy, wz] angular velocity (rad/s); d.timestamp in nanoseconds (optional).
 * Dead-reckoning per the Android gyroscope guide: form the incremental axis-angle rotation
 * over dt as a quaternion, convert to a matrix, and accumulate it. */
function integrateGyro(d) {
    if (!d || !d.values) return;
    const wx = +d.values[0], wy = +d.values[1], wz = +d.values[2];

    // Prefer the sensor timestamp (ns -> s); fall back to the wall clock if it is absent.
    const ts = (d.timestamp !== undefined) ? d.timestamp * NS2S : performance.now() / 1000;

    if (lastTimestamp !== 0) {
        const dt = ts - lastTimestamp;
        if (dt > 0 && dt < 0.5) {                    // ignore zero / abnormally large gaps
            let omega = Math.sqrt(wx*wx + wy*wy + wz*wz);
            let ax = wx, ay = wy, az = wz;
            if (omega > EPSILON) { ax /= omega; ay /= omega; az /= omega; }

            const half = omega * dt / 2.0;
            const s    = Math.sin(half);
            const dR   = quatToMat4(ax*s, ay*s, az*s, Math.cos(half));

            // body-frame accumulation: R_new = R_old * dR  (Android dead-reckoning order)
            gyroMatrix = m4.multiply(gyroMatrix, dR);
        }
    }
    lastTimestamp = ts;
}

/* Connect to the phone's Sensor Server gyroscope stream over WebSocket. */
function connectSensor() {
    const raw = document.getElementById('sensorIp').value.trim();
    if (!raw) { setSensorStatus('error', 'Enter the phone IP'); return; }

    disconnectSensor();                                       // drop any previous socket
    const host = raw.includes(':') ? raw : raw + ':8080';     // default Sensor Server port
    const url  = 'ws://' + host + '/sensor/connect?type=android.sensor.gyroscope';

    setSensorStatus('connecting', 'Connecting...');
    try {
        sensorSocket = new WebSocket(url);
    } catch (e) {
        setSensorStatus('error', 'Bad address');
        return;
    }

    sensorSocket.onopen = function () {
        sensorActive  = true;
        gyroMatrix    = m4.identity();                        // start orientation from neutral
        lastTimestamp = 0;
        setSensorStatus('connected', 'Connected');
    };
    sensorSocket.onmessage = function (ev) {
        try {
            const d = JSON.parse(ev.data);
            integrateGyro(d);
            updateSensorDisplay(d);
        } catch (e) { /* ignore malformed packets */ }
    };
    sensorSocket.onerror = function () {
        setSensorStatus('error', 'Connection error');
    };
    sensorSocket.onclose = function () {
        sensorActive = false;
        setSensorStatus('disconnected', 'Disconnected');
    };
}

/* Close the sensor socket and return control to the mouse trackball. */
function disconnectSensor() {
    if (sensorSocket) {
        sensorSocket.onclose = null;                          // avoid a double status update
        try { sensorSocket.close(); } catch (e) {}
        sensorSocket = null;
    }
    sensorActive = false;
    setSensorStatus('disconnected', 'Disconnected');
}

/* Re-zero the accumulated orientation (gyroscope integration drifts over time). */
function resetOrientation() {
    gyroMatrix    = m4.identity();
    lastTimestamp = 0;
}

/* Colour the status dot and set the label. */
function setSensorStatus(state, text) {
    const colors = { disconnected: '#888', connecting: '#e0a800', connected: '#2faa2f', error: '#c0392b' };
    const dot = document.getElementById('sensorDot');
    if (dot) dot.style.backgroundColor = colors[state] || '#888';
    const label = document.getElementById('sensorStatus');
    if (label) label.textContent = text || state;
}

/* Show the live gyroscope reading when the "Show sensor data" box is ticked. */
function updateSensorDisplay(d) {
    const box = document.getElementById('showSensorData');
    const pre = document.getElementById('sensorData');
    if (!box || !pre || !box.checked) return;
    const v = d.values || [];
    pre.textContent =
        'type: android.sensor.gyroscope (rad/s)\n' +
        'wx = ' + (+v[0]).toFixed(4) + '\n' +
        'wy = ' + (+v[1]).toFixed(4) + '\n' +
        'wz = ' + (+v[2]).toFixed(4) +
        (d.timestamp !== undefined ? '\ntimestamp(ns): ' + d.timestamp : '') +
        (d.accuracy  !== undefined ? '\naccuracy: '      + d.accuracy  : '');
}
