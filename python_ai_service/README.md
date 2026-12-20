# AI Smart Attendance — Python FastAPI & Computer Vision Service

This directory contains the standalone Python FastAPI microservice for multi-face classroom recognition and anti-spoofing using OpenCV, MediaPipe FaceMesh, and InsightFace (`buffalo_l` / ArcFace), plus SQLAlchemy ORM models compatible with the centralized PostgreSQL schema.

## Run locally

```bash
cd python_ai_service
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8001
```

Configure `PYTHON_AI_SERVICE_URL=http://localhost:8001` in the Node/Express environment. Face enrollment and attendance verification use this local service only. If it is unavailable, the app does not call a cloud recognition API and requires manual roster verification.
