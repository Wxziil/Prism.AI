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

    g_model = llama_load_model_from_file(path, mparams);
    env->ReleaseStringUTFChars(jpath, path);

    if (!g_model) {
        LOGE("llama_load_model_from_file failed");
        return JNI_FALSE;
    }

    llama_context_params cparams = llama_context_default_params();
    cparams.n_ctx           = nCtx;
    cparams.n_threads       = nThreads;
    cparams.n_threads_batch = nThreads;
    cparams.flash_attn      = true;

    g_ctx = llama_new_context_with_model(g_model, cparams);
    if (!g_ctx) {
        LOGE("llama_new_context_with_model failed");
        llama_model_free(g_model);
        g_model = nullptr;
        return JNI_FALSE;
    }

    LOGI("Model loaded OK");
    return JNI_TRUE;
}

extern "C" JNIEXPORT void JNICALL
Java_app_localai_MainActivity_llamaGenerateNative(
    JNIEnv* env, jobject /*thiz*/,
    jstring jprompt, jint maxTokens,
    jfloat temp, jfloat topP, jint topK,
    jobject callback) {

    g_abort.store(false);

    jclass cbClass = env->GetObjectClass(callback);
    jmethodID mOnToken = env->GetMethodID(cbClass, "onToken", "(Ljava/lang/String;)V");
    jmethodID mOnDone  = env->GetMethodID(cbClass, "onDone",  "()V");
    jmethodID mOnError = env->GetMethodID(cbClass, "onError", "(Ljava/lang/String;)V");
    if (!mOnToken || !mOnDone || !mOnError) {
        LOGE("Callback methods not found");
        return;
    }

    auto emitError = [&](const char* msg) {
        jstring jm = js_string(env, msg);
        env->CallVoidMethod(callback, mOnError, jm);
        env->DeleteLocalRef(jm);
    };

    if (!g_ctx || !g_model) { emitError("Model not loaded"); return; }

    const char* promptCStr = env->GetStringUTFChars(jprompt, nullptr);
    std::string promptStr(promptCStr);
    env->ReleaseStringUTFChars(jprompt, promptCStr);

    /* --- ТОКЕНИЗАЦИЯ --- */
    std::vector<llama_token> tokens(promptStr.size() + 256);
    int n_tokens = llama_tokenize(
        g_model,
        promptStr.c_str(), (int)promptStr.size(),
        tokens.data(), (int)tokens.size(),
        true,   // add_special
        true    // parse_special
    );
    if (n_tokens < 0) {
        tokens.resize(-n_tokens);
        n_tokens = llama_tokenize(
            g_model, promptStr.c_str(), (int)promptStr.size(),
            tokens.data(), (int)tokens.size(), true, true);
    }
    if (n_tokens < 0) { emitError("Tokenize failed"); return; }
    tokens.resize(n_tokens);
    LOGI("Prompt tokens: %d", n_tokens);

    /* --- ОЧИСТКА KV-CACHE --- */
    llama_kv_cache_clear(g_ctx);

    /* --- САМПЛЕР --- */
    if (g_sampler) llama_sampler_free(g_sampler);
    llama_sampler_chain_params sparams = llama_sampler_chain_default_params();
    g_sampler = llama_sampler_chain_init(sparams);
    if (topK > 0)                       llama_sampler_chain_add(g_sampler, llama_sampler_init_top_k(topK));
    if (topP > 0.f && topP < 1.f)       llama_sampler_chain_add(g_sampler, llama_sampler_init_top_p(topP, 1));
    llama_sampler_chain_add(g_sampler, llama_sampler_init_temp(temp));
    llama_sampler_chain_add(g_sampler, llama_sampler_init_dist(LLAMA_DEFAULT_SEED));

    /* --- ПРОГОН ПРОМПТА --- */
    llama_batch batch = llama_batch_init((int)tokens.size(), 0, 1);
    for (size_t i = 0; i < tokens.size(); i++) {
        batch.token[i]    = tokens[i];
        batch.pos[i]      = (llama_pos)i;
        batch.n_seq_id[i] = 1;
        batch.seq_id[i][0]= 0;
        batch.logits[i]   = (i == tokens.size() - 1) ? 1 : 0;
    }
    batch.n_tokens = (int)tokens.size();

    if (llama_decode(g_ctx, batch) != 0) {
        llama_batch_free(batch);
        emitError("Decode prompt failed");
        return;
    }
    llama_batch_free(batch);

    /* --- ГЕНЕРАЦИЯ --- */
    int n_pos = (int)tokens.size();
    int generated = 0;
    char pieceBuf[256];

    while (generated < maxTokens && !g_abort.load()) {
        llama_token id = llama_sampler_sample(g_sampler, g_ctx, -1);
        if (llama_token_is_eog(g_model, id)) break;

        int plen = llama_token_to_piece(g_model, id, pieceBuf, sizeof(pieceBuf), 0, false);
        if (plen > 0) {
            std::string piece(pieceBuf, plen);
            jstring jp = js_string(env, piece);
            env->CallVoidMethod(callback, mOnToken, jp);
            env->DeleteLocalRef(jp);
        }

        llama_batch single = llama_batch_init(1, 0, 1);
        single.token[0]     = id;
        single.pos[0]       = n_pos;
        single.n_seq_id[0]  = 1;
        single.seq_id[0][0] = 0;
        single.logits[0]    = 1;
        single.n_tokens     = 1;

        if (llama_decode(g_ctx, single) != 0) {
            llama_batch_free(single);
            break;
        }
        llama_batch_free(single);

        n_pos++;
        generated++;

        if (env->ExceptionCheck()) { env->ExceptionClear(); break; }
    }

    env->CallVoidMethod(callback, mOnDone);
}

extern "C" JNIEXPORT void JNICALL
Java_app_localai_MainActivity_llamaAbortNative(JNIEnv*, jobject) {
    g_abort.store(true);
}

extern "C" JNIEXPORT void JNICALL
Java_app_localai_MainActivity_llamaFreeNative(JNIEnv*, jobject) {
    std::lock_guard<std::mutex> lock(g_mutex);
    if (g_sampler) { llama_sampler_free(g_sampler); g_sampler = nullptr; }
    if (g_ctx)     { llama_free(g_ctx);            g_ctx     = nullptr; }
    if (g_model)   { llama_model_free(g_model);    g_model   = nullptr; }
}
