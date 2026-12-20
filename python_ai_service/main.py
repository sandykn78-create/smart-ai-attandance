from typing import Any, Dict, List, Optional
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from pipeline import ClassroomVisionPipeline

app = FastAPI(
    title="AI Smart Attendance Vision Service",
    version="1.1.0",
    description="Multi-face classroom recognition and liveness verification microservice.",
)

pipeline: Optional[ClassroomVisionPipeline] = None


def get_pipeline() -> ClassroomVisionPipeline:
    global pipeline
    if pipeline is None:
        pipeline = ClassroomVisionPipeline()
    return pipeline


class EnrolledCandidate(BaseModel):
    student_id: int
    usn: str
    full_name: str
    has_template: bool = True
    vector: Optional[List[float]] = None


class AnalyzeRequest(BaseModel):
    image_base64: str
    mime_type: str = "image/jpeg"
    challenge_image_base64: Optional[str] = None
    challenge_mime_type: Optional[str] = None
    liveness_prompt: Optional[str] = None
    confidence_threshold: float = 0.68
    liveness_mode: str = "STILL_PHOTO"
    enrolled_students: List[EnrolledCandidate]


class ExtractEmbeddingRequest(BaseModel):
    image_base64: str
    mime_type: str = "image/jpeg"


@app.get("/health")
def health() -> Dict[str, Any]:
    return {"status": "ok", "service": "python-vision-ai"}


@app.post("/api/ai/extract-embedding")
def extract_embedding(payload: ExtractEmbeddingRequest) -> Dict[str, Any]:
    try:
        vision = get_pipeline()
        return vision.extract_single_face_embedding(payload.image_base64)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/ai/detect-and-recognize")
def detect_and_recognize(payload: AnalyzeRequest) -> Dict[str, Any]:
    try:
        vision = get_pipeline()
        candidates = [
            {
                "student_id": s.student_id,
                "usn": s.usn,
                "full_name": s.full_name,
                "has_template": bool(s.has_template and s.vector),
                "vector": s.vector,
            }
            for s in payload.enrolled_students
        ]
        return vision.analyze_classroom_image(
            image_base64=payload.image_base64,
            enrolled_embeddings=candidates,
            confidence_threshold=payload.confidence_threshold,
            liveness_mode=payload.liveness_mode,
            challenge_image_base64=payload.challenge_image_base64,
            liveness_prompt=payload.liveness_prompt,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))
