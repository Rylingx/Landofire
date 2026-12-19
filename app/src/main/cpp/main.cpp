#include <android_native_app_glue.h>
#include <android/log.h>
#include <EGL/egl.h>
#include <GLES2/gl2.h>
#include <cmath>
#include <vector>
#include <cstring>
#include <algorithm>
#include <time.h>

#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, "LOF", __VA_ARGS__)

struct V3 { float x,y,z; };
struct Mat4 { float m[16]; };

static Mat4 identity() {
    Mat4 r{}; r.m[0]=r.m[5]=r.m[10]=r.m[15]=1; return r;
}
static Mat4 multiply(const Mat4&a,const Mat4&b) {
    Mat4 r{};
    for(int c=0;c<4;c++) for(int row=0;row<4;row++)
        for(int k=0;k<4;k++) r.m[c*4+row]+=a.m[k*4+row]*b.m[c*4+k];
    return r;
}
static Mat4 perspective(float fov,float aspect,float n,float f) {
    Mat4 r{}; float t=1.0f/std::tan(fov*0.5f);
    r.m[0]=t/aspect; r.m[5]=t; r.m[10]=(f+n)/(n-f);
    r.m[11]=-1; r.m[14]=(2*f*n)/(n-f); return r;
}
static Mat4 translate(float x,float y,float z) {
    Mat4 r=identity(); r.m[12]=x; r.m[13]=y; r.m[14]=z; return r;
}
static Mat4 scale(float x,float y,float z) {
    Mat4 r=identity(); r.m[0]=x; r.m[5]=y; r.m[10]=z; return r;
}
static Mat4 rotateY(float a) {
    Mat4 r=identity(); float c=std::cos(a),s=std::sin(a);
    r.m[0]=c; r.m[2]=-s; r.m[8]=s; r.m[10]=c; return r;
}
static Mat4 lookAt(V3 eye,V3 target,V3 up) {
    auto norm=[](V3 v){float l=std::sqrt(v.x*v.x+v.y*v.y+v.z*v.z); return V3{v.x/l,v.y/l,v.z/l};};
    auto cross=[](V3 a,V3 b){return V3{a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};};
    auto dot=[](V3 a,V3 b){return a.x*b.x+a.y*b.y+a.z*b.z;};
    V3 f=norm({target.x-eye.x,target.y-eye.y,target.z-eye.z});
    V3 s=norm(cross(f,up)); V3 u=cross(s,f);
    Mat4 r=identity();
    r.m[0]=s.x;r.m[4]=s.y;r.m[8]=s.z;
    r.m[1]=u.x;r.m[5]=u.y;r.m[9]=u.z;
    r.m[2]=-f.x;r.m[6]=-f.y;r.m[10]=-f.z;
    r.m[12]=-dot(s,eye);r.m[13]=-dot(u,eye);r.m[14]=dot(f,eye);
    return r;
}

static const char* VS =
"attribute vec3 aPos; uniform mat4 uMVP; void main(){ gl_Position=uMVP*vec4(aPos,1.0); }";
static const char* FS =
"precision mediump float; uniform vec4 uColor; void main(){ gl_FragColor=uColor; }";

struct Game {
    EGLDisplay display=EGL_NO_DISPLAY; EGLSurface surface=EGL_NO_SURFACE; EGLContext context=EGL_NO_CONTEXT; EGLConfig config=nullptr;
    GLuint program=0,vbo=0; GLint posLoc=-1,mvpLoc=-1,colorLoc=-1;
    int width=1,height=1; float px=0,pz=7, yaw=0;
    bool moveForward=false,moveBack=false,moveLeft=false,moveRight=false;
    int joyPointer=-1; float joyX=0,joyY=0; float axisX=0,axisY=0; // axisX: sağ(+), axisY: irəli(+)
};

static const GLfloat cubeVerts[] = {
 // 36 vertices, unit cube
 -0.5f,-0.5f, 0.5f, 0.5f,-0.5f, 0.5f, 0.5f,0.5f,0.5f, -0.5f,-0.5f,0.5f, 0.5f,0.5f,0.5f, -0.5f,0.5f,0.5f,
  0.5f,-0.5f,-0.5f,-0.5f,-0.5f,-0.5f,-0.5f,0.5f,-0.5f, 0.5f,-0.5f,-0.5f,-0.5f,0.5f,-0.5f,0.5f,0.5f,-0.5f,
 -0.5f,-0.5f,-0.5f,-0.5f,-0.5f,0.5f,-0.5f,0.5f,0.5f, -0.5f,-0.5f,-0.5f,-0.5f,0.5f,0.5f,-0.5f,0.5f,-0.5f,
  0.5f,-0.5f,0.5f,0.5f,-0.5f,-0.5f,0.5f,0.5f,-0.5f, 0.5f,-0.5f,0.5f,0.5f,0.5f,-0.5f,0.5f,0.5f,0.5f,
 -0.5f,0.5f,0.5f,0.5f,0.5f,0.5f,0.5f,0.5f,-0.5f, -0.5f,0.5f,0.5f,0.5f,0.5f,-0.5f,-0.5f,0.5f,-0.5f,
 -0.5f,-0.5f,-0.5f,0.5f,-0.5f,-0.5f,0.5f,-0.5f,0.5f, -0.5f,-0.5f,-0.5f,0.5f,-0.5f,0.5f,-0.5f,-0.5f,0.5f
};

static GLuint compileShader(GLenum type,const char* src) {
    GLuint s=glCreateShader(type); glShaderSource(s,1,&src,nullptr); glCompileShader(s);
    GLint ok=0; glGetShaderiv(s,GL_COMPILE_STATUS,&ok);
    if(!ok){ char log[1024]; glGetShaderInfoLog(s,sizeof(log),nullptr,log); LOGI("shader: %s",log); glDeleteShader(s); return 0; }
    return s;
}
static bool attachWindow(Game&g,ANativeWindow*w) {
    if(g.display==EGL_NO_DISPLAY) {
        const EGLint attrs[]={EGL_RENDERABLE_TYPE,EGL_OPENGL_ES2_BIT,EGL_SURFACE_TYPE,EGL_WINDOW_BIT,EGL_RED_SIZE,8,EGL_GREEN_SIZE,8,EGL_BLUE_SIZE,8,EGL_DEPTH_SIZE,16,EGL_NONE};
        g.display=eglGetDisplay(EGL_DEFAULT_DISPLAY); eglInitialize(g.display,nullptr,nullptr);
        EGLint count=0; if(!eglChooseConfig(g.display,attrs,&g.config,1,&count)||count<1) return false;
        EGLint ctxAttrs[]={EGL_CONTEXT_CLIENT_VERSION,2,EGL_NONE};
        g.context=eglCreateContext(g.display,g.config,EGL_NO_CONTEXT,ctxAttrs);
        if(g.context==EGL_NO_CONTEXT) return false;
        EGLint format; eglGetConfigAttrib(g.display,g.config,EGL_NATIVE_VISUAL_ID,&format);
        ANativeWindow_setBuffersGeometry(w,0,0,format);
        g.surface=eglCreateWindowSurface(g.display,g.config,w,nullptr);
    } else {
        // Surface is recreated after pause; context and config are retained.
        g.surface=eglCreateWindowSurface(g.display,g.config,w,nullptr);
    }
    if(g.surface==EGL_NO_SURFACE || !eglMakeCurrent(g.display,g.surface,g.surface,g.context)) return false;
    eglQuerySurface(g.display,g.surface,EGL_WIDTH,&g.width);
    eglQuerySurface(g.display,g.surface,EGL_HEIGHT,&g.height);
    if(!g.program) {
        GLuint vs=compileShader(GL_VERTEX_SHADER,VS), fs=compileShader(GL_FRAGMENT_SHADER,FS);
        g.program=glCreateProgram(); glAttachShader(g.program,vs); glAttachShader(g.program,fs); glBindAttribLocation(g.program,0,"aPos"); glLinkProgram(g.program);
        glDeleteShader(vs); glDeleteShader(fs);
        g.posLoc=0; g.mvpLoc=glGetUniformLocation(g.program,"uMVP"); g.colorLoc=glGetUniformLocation(g.program,"uColor");
        glGenBuffers(1,&g.vbo); glBindBuffer(GL_ARRAY_BUFFER,g.vbo); glBufferData(GL_ARRAY_BUFFER,sizeof(cubeVerts),cubeVerts,GL_STATIC_DRAW);
        glEnable(GL_DEPTH_TEST);
    }
    return true;
}
static void drawCube(Game&g,const Mat4&vp,float x,float y,float z,float sx,float sy,float sz,float r,float gg,float b) {
    Mat4 model=multiply(translate(x,y,z),scale(sx,sy,sz)); Mat4 mvp=multiply(vp,model);
    glUniformMatrix4fv(g.mvpLoc,1,GL_FALSE,mvp.m); glUniform4f(g.colorLoc,r,gg,b,1);
    glDrawArrays(GL_TRIANGLES,0,36);
}
static void render(Game&g) {
    eglQuerySurface(g.display,g.surface,EGL_WIDTH,&g.width);
    eglQuerySurface(g.display,g.surface,EGL_HEIGHT,&g.height);
    if(g.width<=0||g.height<=0) return;
    glViewport(0,0,g.width,g.height);
    glClearColor(0.48f,0.68f,0.86f,1); glClear(GL_COLOR_BUFFER_BIT|GL_DEPTH_BUFFER_BIT);
    glUseProgram(g.program); glBindBuffer(GL_ARRAY_BUFFER,g.vbo); glEnableVertexAttribArray(0);
    glVertexAttribPointer(0,3,GL_FLOAT,GL_FALSE,0,(void*)0);
    float cy=std::cos(g.yaw), sy=std::sin(g.yaw);
    V3 eye{g.px+sy*7.5f,4.3f,g.pz+cy*7.5f};
    Mat4 view=lookAt(eye,{g.px,1.0f,g.pz},{0,1,0});
    Mat4 proj=perspective(0.95f,(float)g.width/(float)g.height,0.1f,180.0f);
    Mat4 vp=multiply(proj,view);
    drawCube(g,vp,0,-0.45f,0,100,0.8f,100,0.22f,0.36f,0.23f); // grass
    drawCube(g,vp,0,0.02f,0,10,0.08f,100,0.12f,0.13f,0.15f); // road
    drawCube(g,vp,0,0.03f,-13,100,0.08f,9,0.12f,0.13f,0.15f);
    drawCube(g,vp,-6.4f,0.12f,0,2.6f,0.24f,100,0.52f,0.51f,0.47f);
    drawCube(g,vp,6.4f,0.12f,0,2.6f,0.24f,100,0.52f,0.51f,0.47f);
    // Simple city blocks, deliberately low-poly for mobile performance.
    const float xs[]={-17,-29,17,29}; const float zs[]={-29,-5,20,38};
    for(int i=0;i<4;i++) for(int j=0;j<4;j++) {
        float h=7.0f+(float)((i*4+j)*7%12);
        float col=0.48f+0.07f*((i+j)%3);
        drawCube(g,vp,xs[i],h*0.5f,zs[j],7.5f,h,8.5f,col,col*0.94f,col*0.84f);
    }
    // Player capsule approximated by a low-poly block in this first native build.
    drawCube(g,vp,g.px,0.95f,g.pz,0.8f,1.9f,0.65f,0.12f,0.32f,0.78f);
    eglSwapBuffers(g.display,g.surface);
}
static int32_t handleInput(android_app* app,AInputEvent* event) {
    Game*g=(Game*)app->userData;
    if(AInputEvent_getType(event)==AINPUT_EVENT_TYPE_MOTION) {
        int action=AMotionEvent_getAction(event)&AMOTION_EVENT_ACTION_MASK;
        int idx=(AMotionEvent_getAction(event)&AMOTION_EVENT_ACTION_POINTER_INDEX_MASK)>>AMOTION_EVENT_ACTION_POINTER_INDEX_SHIFT;
        float x=AMotionEvent_getX(event,idx), y=AMotionEvent_getY(event,idx);
        if(action==AMOTION_EVENT_ACTION_DOWN || action==AMOTION_EVENT_ACTION_POINTER_DOWN) {
            if(x<g->width*0.48f) { g->joyPointer=AMotionEvent_getPointerId(event,idx); g->joyX=x; g->joyY=y; }
        } else if(action==AMOTION_EVENT_ACTION_MOVE) {
            for(int32_t i=0;i<(int32_t)AMotionEvent_getPointerCount(event);i++) if(AMotionEvent_getPointerId(event,i)==g->joyPointer) {
                float dx=AMotionEvent_getX(event,i)-g->joyX, dy=AMotionEvent_getY(event,i)-g->joyY;
                float len=std::sqrt(dx*dx+dy*dy); if(len>70){dx*=70/len;dy*=70/len;}
                g->axisX=dx/70.0f; g->axisY=-dy/70.0f;
            }
        } else if(action==AMOTION_EVENT_ACTION_UP || action==AMOTION_EVENT_ACTION_POINTER_UP || action==AMOTION_EVENT_ACTION_CANCEL) {
            if(action==AMOTION_EVENT_ACTION_CANCEL || AMotionEvent_getPointerId(event,idx)==g->joyPointer) { g->joyPointer=-1; g->axisX=0; g->axisY=0; }
        }
        return 1;
    }
    return 0;
}
static void cmd(android_app* app,int32_t cmd) {
    Game*g=(Game*)app->userData;
    if(cmd==APP_CMD_INIT_WINDOW && app->window) attachWindow(*g,app->window);
    else if(cmd==APP_CMD_TERM_WINDOW) {
        if(g->display!=EGL_NO_DISPLAY) {
            eglMakeCurrent(g->display,EGL_NO_SURFACE,EGL_NO_SURFACE,EGL_NO_CONTEXT);
            if(g->surface!=EGL_NO_SURFACE) eglDestroySurface(g->display,g->surface);
            g->surface=EGL_NO_SURFACE;
        }
    }
}
static double nowSeconds() {
    timespec ts; clock_gettime(CLOCK_MONOTONIC,&ts); return ts.tv_sec+ts.tv_nsec*1e-9;
}
static void shutdownEgl(Game&g) {
    if(g.display==EGL_NO_DISPLAY) return;
    eglMakeCurrent(g.display,EGL_NO_SURFACE,EGL_NO_SURFACE,EGL_NO_CONTEXT);
    if(g.surface!=EGL_NO_SURFACE) eglDestroySurface(g.display,g.surface);
    if(g.context!=EGL_NO_CONTEXT) eglDestroyContext(g.display,g.context);
    eglTerminate(g.display);
    g.display=EGL_NO_DISPLAY; g.surface=EGL_NO_SURFACE; g.context=EGL_NO_CONTEXT;
}
void android_main(android_app* app) {
    Game game; app->userData=&game; app->onAppCmd=cmd; app->onInputEvent=handleInput;
    double last=nowSeconds();
    while(true) {
        int events; android_poll_source* source;
        while(ALooper_pollOnce(game.surface==EGL_NO_SURFACE?-1:0,nullptr,&events,(void**)&source)>=0) {
            if(source) source->process(app,source);
            if(app->destroyRequested) { shutdownEgl(game); return; }
        }
        double t=nowSeconds(); float dt=(float)std::min(t-last,0.1); last=t;
        if(game.surface!=EGL_NO_SURFACE) {
            // Joystick hər kadrda tətbiq olunur (barmaq yerində dayansa da hərəkət davam edir).
            const float speed=6.0f; // vahid/saniyə
            float cy=std::cos(game.yaw), sy=std::sin(game.yaw);
            game.px += (game.axisX*cy-game.axisY*sy)*speed*dt;
            game.pz += (game.axisX*sy+game.axisY*cy)*speed*dt;
            game.px=std::clamp(game.px,-42.0f,42.0f);
            game.pz=std::clamp(game.pz,-42.0f,42.0f);
            render(game);
        }
    }
}
