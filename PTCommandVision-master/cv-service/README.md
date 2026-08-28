# Command Vision CV Service

Standalone FastAPI/OpenCV service for real pitch-video decoding, ball tracking, trajectory fitting, and calibrated front-of-home-plate crossing. Computer vision runs here, not in Next.js/Vercel.

## Public API

- `GET /health` — readiness and runtime metadata.
- `POST /video-info` — multipart `file`; validates and decodes the video, returning duration, dimensions, FPS, and frame count.
- `POST /analyze-pitch` — multipart `file`, required `calibration` JSON, optional `strike_zone` JSON. Returns measured pitch coordinates and diagnostics, or a truthful structured failure.

The original `/videos`, `/videos/{id}/meta`, `/videos/{id}/frames/{index}`, and `DELETE /videos/{id}` routes remain as compatibility helpers.

## Local development

Requires Python 3.11+, FFmpeg, and OpenCV's FFmpeg backend.

```bash
cd cv-service
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Do not ship `.venv`; Docker installs the runtime dependencies from `requirements.txt`.

## Docker

```bash
docker build -t command-vision-cv .
docker run --rm -p 8000:8000 --env-file .env command-vision-cv
```

The image installs FFmpeg and uses `opencv-python-headless`. The startup command binds to `0.0.0.0` and uses `${PORT:-8000}` for Render/Railway.

## Deploy on Render

1. Create a **Web Service** from the repository.
2. Set **Root Directory** to `cv-service`.
3. Choose **Docker** as the runtime. Render uses the existing `Dockerfile`.
4. Add environment variables from `.env.example`, especially `CV_ALLOWED_ORIGINS` and any desired processing limits.
5. Deploy. Render provides a public URL such as `https://command-vision-cv.onrender.com`.
6. Test it:

```bash
curl https://command-vision-cv.onrender.com/health
```

## Deploy on Railway

1. Create a new Railway service from the repository.
2. Set the service root/directly deployed directory to `cv-service` if configuring from a monorepo.
3. Railway detects and builds the existing `Dockerfile`.
4. Add the environment variables from `.env.example`.
5. Generate a public domain in the service's networking settings, for example `https://command-vision-cv-production.up.railway.app`.
6. Test it:

```bash
curl https://command-vision-cv-production.up.railway.app/health
```

## Connect the Next.js app

Set this Vercel project variable:

```text
CV_SERVICE_URL=https://your-cv-service-domain
```

The browser never calls the CV service directly. The Next.js server proxy calls:

```text
${CV_SERVICE_URL}/analyze-pitch
```

If `CV_SERVICE_URL` is unset, the proxy returns a clear configuration error and never returns mock pitch data.

## API examples

Probe a video:

```bash
curl -X POST https://your-cv-service-domain/video-info \
  -F 'file=@pitch.mp4;type=video/mp4'
```

Analyze a pitch. The six points are normalized 0–1 coordinates in the uploaded video's native frame:

```bash
curl -X POST https://your-cv-service-domain/analyze-pitch \
  -F 'file=@pitch.mp4;type=video/mp4' \
  -F 'calibration={"frame_time_seconds":0,"points":{"plateLeft":{"x":0.38,"y":0.92},"plateRight":{"x":0.62,"y":0.92},"plateFront":{"x":0.50,"y":0.97},"plateBack":{"x":0.50,"y":0.87},"zoneTop":{"x":0.30,"y":0.55},"zoneBottom":{"x":0.30,"y":0.85}},"zone_height_inches":24}' \
  -F 'strike_zone={"zone_height_inches":24}'
```

Successful results contain only calculated `plate_x_inches`, `plate_y_inches`, `confidence`, detections, trajectory, and diagnostics. Failures use codes such as `INVALID_CALIBRATION`, `VIDEO_DECODE_ERROR`, `INSUFFICIENT_TRACK`, and `NO_PLATE_CROSSING`; an HTTP success alone does not imply softball tracking accuracy.

## Limits and known limitations

Uploads, duration, frame count, inference fraction, and detection thresholds are configurable with `CV_*` variables. Each public analysis uses temporary service storage and cleans it in a `finally` block. The current algorithm assumes a stationary camera, a visible/high-contrast ball, and a useful apparent-size change; it is an MVP background/blob tracker, not a validated production softball model. Single-camera depth is inferred from apparent ball size, so calibration, blur, occlusion, lighting, camera motion, and clips that end before the plate can materially reduce accuracy.
