PaddleOCR in the browser, used by the ID reader (app/m/js/paddle.js). Loaded only when an ID photo is read; nothing is sent anywhere.
- det.onnx  = PP-OCRv3 text detection (ch_PP-OCRv3_det_infer), PaddleOCR, Apache-2.0 (LICENSE-Apache-2.0.txt)
- rec.onnx  = PP-OCRv3 text recognition (ch_PP-OCRv3_rec_infer), PaddleOCR, Apache-2.0; keys.txt = its character list
- cls.onnx  = text direction 0/180 (ch_ppocr_mobile_v2.0_cls_infer), PaddleOCR, Apache-2.0
  ONNX copies as shipped in the rapidocr_onnxruntime 1.2.3 package (RapidOCR, Apache-2.0).
  https://github.com/PaddlePaddle/PaddleOCR  https://github.com/RapidAI/RapidOCR
- ort.wasm.min.js, ort-wasm-simd-threaded.mjs/.wasm = onnxruntime-web 1.22.0 (Microsoft, MIT): https://github.com/microsoft/onnxruntime
