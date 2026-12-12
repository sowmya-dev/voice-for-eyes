FROM python:3.11-slim
# inference-sdk depends on opencv-python, which needs these system libraries.
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
# The voice model for speaker-labels (WeSpeaker ResNet34 LM). The release tag really is spelled this way.
RUN mkdir models
ADD --chmod=644 --checksum=sha256:ce2c5db3fb2c438f1d58de35577c951bc27ea0d41ef74968de4a480a1a59e39b \
  https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx models/voice.onnx
# The noise filter's model (GTCRN), used only with DENOISE=on.
ADD --chmod=644 --checksum=sha256:e77603ac0c23dac3227dd2d7135b3a585cbee2679048aecfa886657d3ae1b534 \
  https://github.com/k2-fsa/sherpa-onnx/releases/download/speech-enhancement-models/gtcrn_simple.onnx models/denoise.onnx
COPY app/ app/
USER nobody
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/status', timeout=2)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log", \
  "--ws-max-size", "131072", "--ws-max-queue", "8", "--ws-per-message-deflate", "false"]
