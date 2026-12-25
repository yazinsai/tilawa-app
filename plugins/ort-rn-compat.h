// Force-included into onnxruntime-react-native's sources (OnnxruntimeModule.mm in the pod, its C++ on Android) by
// plugins/with-ort.js. Fixes for onnxruntime-react-native 1.24.3; see docs/sdk-findings.md.
#ifdef __OBJC__
#import <React/RCTBridge.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTJSThread.h>

// Finding 4. OnnxruntimeModule.mm casts the bridge to RCTCxxBridge to read `runtime`; React Native 0.88 no longer
// declares that class, but the bridgeless RCTBridgeProxy it actually receives still answers `runtime`. Declaring the
// selector is enough: the cast never references the class symbol.
@interface RCTCxxBridge : RCTBridge
@property (nonatomic, readonly) void *runtime;
@end

// Finding 9. The module keeps its JSI Env (which holds a jsi::WeakObject) in a file-static `env` and resets it only in
// -dealloc, after React Native has destroyed the JS runtime, so any reload after the engine loaded (reloadAppAsync on
// a language change, a dev reload) crashes in jsi::Pointer::~Pointer. React Native invalidates modules whose method
// queue is the JS thread inline, before it destroys the runtime, so releasing `env` there is safe. RCT_EXPORT_MODULE
// sits right after `env` in that file, so this copy of React Native's macro (the static-registration variant) adds
// both methods. RCTBridgeModule.h is imported once, so the file's own import keeps this definition.
#undef RCT_EXPORT_MODULE
#define RCT_EXPORT_MODULE(js_name)                    \
  RCT_EXTERN void RCTRegisterModule(Class);           \
  +(NSString *)moduleName { return @ #js_name; }      \
  +(void)load { RCTRegisterModule(self); }            \
  -(dispatch_queue_t)methodQueue { return RCTJSThread; } \
  -(void)invalidate { env.reset(); }
#endif

// Finding 12. On 32-bit ARM, ONNX Runtime's CommonSubexpressionElimination reads a tensor attribute through a pointer
// that isn't aligned, and phones whose kernel doesn't repair that read die with SIGBUS each time the model opens. Every
// session is created without that optimizer there. The class stands in for Ort::SessionOptions in the files below it.
// CMake's own compiler test gets this header too, without ONNX Runtime's include path.
#if defined(__arm__) && __has_include(<onnxruntime_cxx_api.h>)
#include <onnxruntime_cxx_api.h>
namespace Ort {
struct CompatSessionOptions : SessionOptions {
  CompatSessionOptions() { AddConfigEntry("optimization.disable_specified_optimizers", "CommonSubexpressionElimination"); }
};
}  // namespace Ort
#define SessionOptions CompatSessionOptions
#endif
