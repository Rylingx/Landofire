cmake_minimum_required(VERSION 3.22.1)
project(landoffire C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# native_app_glue birbaşa paylaşılan kitabxananın içinə tərtib olunur
# (statik kitabxana kimi qoşulanda ANativeActivity_onCreate linker tərəfindən atıla bilir).
set(GLUE_DIR ${CMAKE_ANDROID_NDK}/sources/android/native_app_glue)

add_library(landoffire SHARED
    main.cpp
    ${GLUE_DIR}/android_native_app_glue.c)

target_include_directories(landoffire PRIVATE ${GLUE_DIR})

# 16 KB page size dəstəyi (Android 15+ / Google Play)
target_link_options(landoffire PRIVATE -Wl,-z,max-page-size=16384)

# ANativeActivity_onCreate NativeActivity tərəfindən dinamik axtarılır, ixrac olunmalıdır
target_link_options(landoffire PRIVATE -u ANativeActivity_onCreate)

target_link_libraries(landoffire android log GLESv2 EGL)
