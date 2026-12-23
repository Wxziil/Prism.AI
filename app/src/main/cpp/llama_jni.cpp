#include <jni.h>
#include <android/log.h>
#include <atomic>
#include <string>
#include <vector>
#include <mutex>

#include "llama.h"

#define LOG_TAG "PrismNative"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO,  LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

static llama_model*   g_model   = nullptr;
static llama_context* g_ctx     = nullptr;
static llama_sampler* g_sampler = nullptr;
static std::atomic<bool> g_abort{false};
static std::mutex g_mutex;

extern "C" jint JNI_OnLoad(JavaVM* /*vm*/, void* /*reserved*/) {
    llama_backend_init();
    LOGI("llama backend initialized");
    return JNI_VERSION_1_6;
}

static jstring js_string(JNIEnv* env, const std::string& s) {
    return env->NewStringUTF(s.c_str());
}

extern "C" JNIEXPORT jboolean JNICALL
Java_app_localai_MainActivity_llamaLoadNative(
    JNIEnv* env, jobject /*thiz*/,
    jstring jpath, jint nCtx, jint nThreads, jint nGpuLayers) {

    std::lock_guard<std::mutex> lock(g_mutex);

    if (g_sampler) { llama_sampler_free(g_sampler); g_sampler = nullptr; }
    if (g_ctx)     { llama_free(g_ctx);            g_ctx     = nullptr; }
    if (g_model)   { llama_model_free(g_model);    g_model   = nullptr; }

    const char* path = env->GetStringUTFChars(jpath, nullptr);
    LOGI("Loading model: %s (ctx=%d, threads=%d, gpu=%d)", path, nCtx, nThreads, nGpuLayers);

    llama_model_params mparams = llama_model_default_params();
    mparams.n_gpu_layers = nGpuLayers;
    mparams.use_mmap = true;
    mparams.use_mlock = false;

    // ИСПРАВЛЕНО: llama_load_model_from_file -> llama_model_load_from_file
    g_model = llama_model_load_from_file(path, mparams);
    env->ReleaseStringUTFChars(jpath, path);

    if (!g_model) {
        LOGE("llama_model_load_from_file failed");
        return JNI_FALSE;
    }

    llama_context_params cparams = llama_context_default_params();
    cparams.n_ctx           = nCtx;
    cparams.n_threads       = nThreads;
    cparams.n_threads_batch = nThreads;
    cparams.flash_attn      = true;

    // ИСПРАВЛЕНО: llama_new_context_with_model -> llama_init_from_model
    g_ctx = llama_init_from_model(g_model, cparams);
    if (!g_ctx) {
        LOGE("llama_init_from_model failed");
        llama_model_free(g_model);
        g_model = nullptr;
        return JNI_FALSE;
    }

    LOGI("Model loaded OK");
    return JNI_TRUE;
}

// ... остальные функции (llamaGenerateNative, llamaAbortNative, llamaFreeNative) 
// остаются без изменений, но в llamaFreeNative также используйте llama_model_free.
