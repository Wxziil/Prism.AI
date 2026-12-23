cmake_minimum_required(VERSION 3.22)
project(prism CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Отключаем авто-детект CPU (ломается при кросс-компиляции под Android)
set(GGML_NATIVE OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_LLAMAFILE OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)

add_subdirectory(llama.cpp)

add_library(prism SHARED llama_jni.cpp)

target_compile_options(prism PRIVATE
    -O3
    -ffast-math
    -fno-exceptions
    -fno-rtti
    -DNDEBUG
)

target_link_libraries(prism
    llama
    android
    log
)
