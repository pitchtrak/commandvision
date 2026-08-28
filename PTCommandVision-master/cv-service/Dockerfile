FROM python:3.11-slim

# libgl1/libglib2.0-0 are OpenCV's usual missing-.so culprits on slim images.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

ENV CV_STORAGE_DIR=/data/command-vision-storage
RUN mkdir -p /data/command-vision-storage

EXPOSE 8000

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
