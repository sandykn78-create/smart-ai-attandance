import logging
from typing import Any, Dict, List, Literal, Optional
from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel, Field

from pipeline import ClassroomVisionPipeline

app = FastAPI(
    title="AI Smart Attendance Vision Service",
    version="1.1.0",
    description="Multi-face classroom recognition and liveness verification microservice.",
)

pipeline: Optional[ClassroomVisionPipeline] = None
logger = logging.getLogger(__name__)


def get_pipeline() -> ClassroomVisionPipeline:
    global pipeline
    if pipeline is None:
        pipeline = ClassroomVisionPipeline()
    return pipeline


@app.on_event("startup")
def warm_up_vision_pipeline() -> None:
    """Load InsightFace and MediaPipe before accepting attendance requests."""
    try:
        get_pipeline()
    except Exception as exc:
        # Keep the service available for health checks and allow the existing
        # Node fallback path to handle a missing/broken local model runtime.
        logger.exception("Vision model warm-up failed; inference is unavailable", exc_info=exc)


class ReferenceImage(BaseModel):
    image_base64: str = Field(min_length=16, max_length=14_000_000)
    mime_type: str = "image/jpeg"


class EnrolledCandidate(BaseModel):
    student_id: int
    usn: str
    full_name: str
    has_template: bool = True
    vector: Optional[List[float]] = Field(default=None, min_length=512, max_length=512)
    reference_images: List[ReferenceImage] = Field(default_factory=list, max_length=3)


class AnalyzeRequest(BaseModel):
    image_base64: str = Field(min_length=16, max_length=14_000_000)
    mime_type: str = "image/jpeg"
    challenge_image_base64: Optional[str] = Field(default=None, min_length=16, max_length=14_000_000)
    challenge_mime_type: Optional[str] = None
    liveness_prompt: Optional[str] = None
    confidence_threshold: float = Field(default=0.68, ge=0.4, le=1.0, allow_inf_nan=False)
    liveness_mode: Literal["STILL_PHOTO", "ACTIVE_CHALLENGE"] = "STILL_PHOTO"
    enrolled_students: List[EnrolledCandidate] = Field(max_length=250)


class ExtractEmbeddingRequest(BaseModel):
    image_base64: str = Field(min_length=16, max_length=14_000_000)
    mime_type: str = "image/jpeg"


@app.get("/health")
def health(response: Response) -> Dict[str, Any]:
    ready = pipeline is not None and pipeline.face_analyzer is not None
    if not ready:
        response.status_code = 503
    return {"status": "ok" if ready else "not_ready", "service": "python-vision-ai"}


@app.post("/api/ai/extract-embedding")
def extract_embedding(payload: ExtractEmbeddingRequest) -> Dict[str, Any]:
    try:
        vision = get_pipeline()
        return vision.extract_single_face_embedding(payload.image_base64)
    except Exception as exc:
        logger.exception("Embedding extraction failed")
        raise HTTPException(status_code=500, detail="Local face embedding extraction failed.") from exc


@app.post("/api/ai/detect-and-recognize")
def detect_and_recognize(payload: AnalyzeRequest) -> Dict[str, Any]:
    try:
        vision = get_pipeline()
        candidates = []
        for student in payload.enrolled_students:
            vector = student.vector
            # Extract missing templates from existing enrollment/profile photos on-device.
            if not vector and student.reference_images:
                vectors = []
                for reference in student.reference_images:
                    extracted = vision.extract_single_face_embedding(reference.image_base64)
                    if extracted.get("face_count") == 1 and extracted.get("vector"):
                        vectors.append(extracted["vector"])
                if vectors:
                    import numpy as np

                    mean_vector = np.mean(np.asarray(vectors, dtype=np.float32), axis=0)
                    norm = float(np.linalg.norm(mean_vector))
                    if norm > 1e-6:
                        vector = (mean_vector / norm).tolist()
            candidates.append(
                {
                    "student_id": student.student_id,
                    "usn": student.usn,
                    "full_name": student.full_name,
                    "has_template": bool(student.has_template and vector),
                    "vector": vector,
                }
            )
        return vision.analyze_classroom_image(
            image_base64=payload.image_base64,
            enrolled_embeddings=candidates,
            confidence_threshold=payload.confidence_threshold,
            liveness_mode=payload.liveness_mode,
            challenge_image_base64=payload.challenge_image_base64,
            liveness_prompt=payload.liveness_prompt,
        )
    except Exception as exc:
        logger.exception("Classroom recognition failed")
        raise HTTPException(status_code=500, detail="Local face recognition failed.") from exc
