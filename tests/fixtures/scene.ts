/** A page with a WebGL2 cube that turns by itself, with scrolling and with the pointer. */
export const scenePage = `<!doctype html>
<html lang="en"><head><title>Scene fixture</title><style>
body { margin: 0; background: #101820; color: #fff; font: 16px Arial, sans-serif; }
canvas { position: fixed; inset: 0; width: 100vw; height: 100vh; }
main { position: relative; pointer-events: none; height: 3600px; }
</style></head><body><canvas id="stage" width="720" height="450"></canvas><main><h1>Scene</h1></main><script>
const canvas = document.getElementById("stage");
const gl = canvas.getContext("webgl2");
const shader = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); return s; };
const link = (vertex, fragment) => { const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, "#version 300 es\\n" + vertex)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, "#version 300 es\\nprecision highp float;" + fragment)); gl.linkProgram(p); return p; };
const cube = link("in vec3 position;uniform float uTime,uScroll;uniform vec2 uPointer;out vec3 p;void main(){p=position;float a=uTime*.5+uPointer.x,b=uScroll*3.+uPointer.y;vec3 q=vec3(position.x*cos(a)+position.z*sin(a),position.y,position.z*cos(a)-position.x*sin(a));q=vec3(q.x,q.y*cos(b)-q.z*sin(b),q.y*sin(b)+q.z*cos(b));gl_Position=vec4(q.x*.6,q.y,q.z*.3,2.);}", "in vec3 p;uniform sampler2D map;out vec4 color;void main(){color=vec4(texture(map,p.xy*.5+.5).rgb*(.6+.4*p.z),1);}");
const post = link("out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0,1);}", "in vec2 uv;uniform sampler2D frame;out vec4 color;void main(){color=texture(frame,uv);}");
const many = gl.getExtension("WEBGL_multi_draw");
const marks = link("flat out int id;void main(){id=gl_DrawID;vec2 uv=vec2(gl_VertexID%3&1,gl_VertexID%3>>1);gl_Position=vec4(uv*.6+vec2(gl_DrawID==0?-1.:.4,-1),0,1);}".replace("flat", "\\n#extension GL_ANGLE_multi_draw:require\\nflat"), "precision highp usampler2D;flat in int id;uniform usampler2D picks;out vec4 color;void main(){color=vec4(vec3(texelFetch(picks,ivec2(id,0),0).rgb)/70000.,1);}");
const picks = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, picks); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, 2, 1, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, new Uint32Array([70000,0,0,0, 0,70000,35000,0])); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
const corners = [], index = [];
for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) { const at = corners.length / 3; for (const [a, b] of [[-1,-1],[1,-1],[1,1],[-1,1]]) { const v = [0,0,0]; v[axis] = side; v[(axis+1)%3] = a; v[(axis+2)%3] = b; corners.push(...v); } index.push(at,at+1,at+2,at,at+2,at+3); }
const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
const at = gl.getAttribLocation(cube, "position"); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 0, 0);
gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
const map = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, map); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255,90,40,255, 40,120,255,255, 40,220,120,255, 250,220,60,255])); gl.generateMipmap(gl.TEXTURE_2D);
const frame = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, frame); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 720, 450, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
const buffer = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, buffer); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, frame, 0);
const depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 720, 450); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
const pointer = [0, 0]; addEventListener("pointermove", (e) => { pointer[0] = e.clientX / innerWidth * 2 - 1; pointer[1] = e.clientY / innerHeight * 2 - 1; });
const set = (name) => gl.getUniformLocation(cube, name);
function draw(now, scroll = scrollY / 2700) {
  gl.viewport(0, 0, 720, 450); gl.enable(gl.DEPTH_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer); gl.clearColor(.06, .09, .13, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(cube); gl.bindVertexArray(vao); gl.bindTexture(gl.TEXTURE_2D, map);
  gl.uniform1f(set("uTime"), now / 1000); gl.uniform1f(set("uScroll"), scroll); gl.uniform2fv(set("uPointer"), pointer);
  gl.drawElements(gl.TRIANGLES, 36, gl.UNSIGNED_SHORT, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null);
  gl.useProgram(post); gl.bindTexture(gl.TEXTURE_2D, frame); gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.useProgram(marks); gl.bindTexture(gl.TEXTURE_2D, picks); many.multiDrawArraysWEBGL(gl.TRIANGLES, [0, 3], 0, [3, 3], 0, 2);
  requestAnimationFrame((time) => draw(time));
}
window.drawAt = (seconds, scroll) => draw(seconds * 1000, scroll);
requestAnimationFrame((time) => draw(time));
</script></body></html>`;
