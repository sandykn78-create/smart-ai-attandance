# AI Smart Attendance — Python FastAPI & Computer Vision Service

This directory contains the standalone Python FastAPI microservice for multi-face classroom recognition and anti-spoofing using OpenCV, MediaPipe FaceMesh, and InsightFace (`buffalo_l` / ArcFace), plus SQLAlchemy ORM models compatible with the centralized PostgreSQL schema.

## Running Externally

```bash
cd python_ai_service
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8001
```

Configure `PYTHON_AI_SERVICE_URL=http://localhost:8001` in the Node/Express environment to route classroom image uploads to this live pipeline. When `PYTHON_AI_SERVICE_URL` is not connected, the Express backend automatically runs in a clearly labeled **Integration Demo Mode** without misrepresenting simulated outputs as real biometric inference.
