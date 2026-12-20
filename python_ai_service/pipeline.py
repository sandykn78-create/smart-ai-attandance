import base64
import math
from typing import Any, Dict, List, Optional

import cv2
import mediapipe as mp
import numpy as np

try:
    from insightface.app import FaceAnalysis
except ImportError:  # pragma: no cover
    FaceAnalysis = None  # type: ignore


class ClassroomVisionPipeline:
    """
    Multi-face classroom recognition and anti-spoofing pipeline using
    OpenCV, MediaPipe FaceMesh, and InsightFace (ArcFace buffalo_l).
    """

    def __init__(self) -> None:
        self.face_analyzer = None
        if FaceAnalysis is not None:
            # Prefer CUDA when the installed ONNX Runtime exposes it, while
            # keeping the existing CPU path as a reliable fallback.
            available = set(__import__("onnxruntime").get_available_providers())
            providers = [
                provider
                for provider in ("CUDAExecutionProvider", "CPUExecutionProvider")
                if provider in available
            ]
            self.face_analyzer = FaceAnalysis(
                name="buffalo_l", providers=providers or ["CPUExecutionProvider"]
            )
            self.face_analyzer.prepare(ctx_id=0, det_size=(640, 640))
        self.mp_face_mesh = mp.solutions.face_mesh.FaceMesh(
            static_image_mode=True,
            max_num_faces=30,
            refine_landmarks=True,
            min_detection_confidence=0.5,
        )

    @staticmethod
    def decode_base64_image(image_base64: str) -> np.ndarray:
        raw = base64.b64decode(image_base64, validate=True)
        if len(raw) > 10 * 1024 * 1024:
            raise ValueError("Image exceeds the 10 MB processing limit.")
        arr = np.frombuffer(raw, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Unable to decode classroom photograph.")
        return img

    @staticmethod
    def cosine_similarity(a: np.ndarray, b: np.ndarray) -> float:
        na = np.linalg.norm(a)
        nb = np.linalg.norm(b)
        if na < 1e-6 or nb < 1e-6:
            return 0.0
        return float(np.dot(a, b) / (na * nb))

    @staticmethod
    def laplacian_texture_score(face_crop: np.ndarray) -> float:
        """Basic texture/sharpness presentation-attack cue (Laplacian variance)."""
        if face_crop.size == 0:
            return 0.0
        gray = cv2.cvtColor(face_crop, cv2.COLOR_BGR2GRAY)
        return float(cv2.Laplacian(gray, cv2.CV_64F).var())

    @staticmethod
    def estimate_ear_and_pose(landmarks, img_w: int, img_h: int) -> Dict[str, float]:
        left_eye_idx = [33, 160, 158, 133, 153, 144]
        pts = [(landmarks[i].x * img_w, landmarks[i].y * img_h) for i in left_eye_idx]
        v1 = math.dist(pts[1], pts[5])
        v2 = math.dist(pts[2], pts[4])
        h = math.dist(pts[0], pts[3]) + 1e-6
        ear = (v1 + v2) / (2.0 * h)

        nose_x = landmarks[1].x
        left_cheek_x = landmarks[234].x
        right_cheek_x = landmarks[454].x
        span = max(abs(right_cheek_x - left_cheek_x), 1e-5)
        yaw_offset = (nose_x - (left_cheek_x + right_cheek_x) / 2.0) / span
        return {"ear": round(ear, 3), "yaw_offset": round(yaw_offset, 3)}

    def extract_single_face_embedding(self, image_base64: str) -> Dict[str, Any]:
        if self.face_analyzer is None:
            raise RuntimeError("InsightFace runtime is not loaded in this Python environment.")

        img = self.decode_base64_image(image_base64)
        h, w = img.shape[:2]
        detected_faces = self.face_analyzer.get(img)
        face_count = len(detected_faces)

        if face_count != 1:
            return {
                "face_count": face_count,
                "quality_score": 0.0,
                "vector": None,
                "model_name": "InsightFace-ArcFace-r100",
                "embedding_version": "buffalo_l",
                "reason": (
                    "No face detected in biometric sample."
                    if face_count == 0
                    else f"Detected {face_count} faces; biometric sample must contain exactly 1 student face."
                ),
            }

        face = detected_faces[0]
        x1, y1, x2, y2 = [int(v) for v in face.bbox]
        crop = img[max(0, y1) : min(h, y2), max(0, x1) : min(w, x2)]
        texture_var = self.laplacian_texture_score(crop)
        det_score = float(getattr(face, "det_score", 0.85))
        quality_score = min(1.0, max(0.0, det_score * 0.7 + min(texture_var / 150.0, 1.0) * 0.3))

        return {
            "face_count": 1,
            "quality_score": round(quality_score, 3),
            "vector": [float(x) for x in face.normed_embedding.tolist()],
            "model_name": "InsightFace-ArcFace-r100",
            "embedding_version": "buffalo_l",
            "reason": "Single clear face verified and ArcFace embedding extracted.",
        }

    def verify_two_frame_motion(
        self, primary_img: np.ndarray, challenge_img: np.ndarray
    ) -> Dict[str, Any]:
        ph, pw = primary_img.shape[:2]
        ch, cw = challenge_img.shape[:2]
        p_mesh = self.mp_face_mesh.process(cv2.cvtColor(primary_img, cv2.COLOR_BGR2RGB))
        c_mesh = self.mp_face_mesh.process(cv2.cvtColor(challenge_img, cv2.COLOR_BGR2RGB))

        if not p_mesh.multi_face_landmarks or not c_mesh.multi_face_landmarks:
            return {
                "passed": False,
                "note": "Could not track facial landmarks across both challenge frames.",
            }

        p_pose = self.estimate_ear_and_pose(p_mesh.multi_face_landmarks[0].landmark, pw, ph)
        c_pose = self.estimate_ear_and_pose(c_mesh.multi_face_landmarks[0].landmark, cw, ch)
        ear_delta = abs(p_pose["ear"] - c_pose["ear"])
        yaw_delta = abs(p_pose["yaw_offset"] - c_pose["yaw_offset"])

        # Require measurable blink (EAR delta) or head yaw movement
        passed = ear_delta >= 0.04 or yaw_delta >= 0.035
        return {
            "passed": passed,
            "note": (
                f"Two-frame active liveness verified (EAR delta={ear_delta:.3f}, yaw delta={yaw_delta:.3f})."
                if passed
                else f"Insufficient live motion between frames (EAR delta={ear_delta:.3f}, yaw delta={yaw_delta:.3f}); manual verification required."
            ),
        }

    def analyze_classroom_image(
        self,
        image_base64: str,
        enrolled_embeddings: List[Dict[str, Any]],
        confidence_threshold: float = 0.68,
        liveness_mode: str = "STILL_PHOTO",
        challenge_image_base64: Optional[str] = None,
        liveness_prompt: Optional[str] = None,
    ) -> Dict[str, Any]:
        img = self.decode_base64_image(image_base64)
        h, w = img.shape[:2]

        if self.face_analyzer is None:
            raise RuntimeError(
                "InsightFace runtime is not loaded in this Python environment."
            )

        detected_faces = self.face_analyzer.get(img)

        two_frame_result: Optional[Dict[str, Any]] = None
        if liveness_mode == "ACTIVE_CHALLENGE" and challenge_image_base64:
            challenge_img = self.decode_base64_image(challenge_image_base64)
            if challenge_img.shape == img.shape and np.array_equal(challenge_img, img):
                two_frame_result = {
                    "passed": False,
                    "note": "Identical challenge frames detected (static replay attack suspected).",
                }
            else:
                two_frame_result = self.verify_two_frame_motion(img, challenge_img)

        # Convert and normalize templates once. The prior nested loop rebuilt
        # every candidate array and recomputed its norm for every detected face.
        valid_candidates: List[Dict[str, Any]] = []
        candidate_vectors: List[np.ndarray] = []
        for candidate in enrolled_embeddings:
            vector = candidate.get("vector")
            if not vector:
                continue
            candidate_vector = np.asarray(vector, dtype=np.float32).reshape(-1)
            norm = float(np.linalg.norm(candidate_vector))
            if norm < 1e-6:
                continue
            if candidate_vectors and candidate_vector.size != candidate_vectors[0].size:
                continue
            valid_candidates.append(candidate)
            candidate_vectors.append(candidate_vector / norm)
        candidate_matrix = (
            np.stack(candidate_vectors, axis=0) if candidate_vectors else None
        )

        raw_matches: List[Dict[str, Any]] = []
        matched_counts: Dict[int, int] = {}

        for idx, face in enumerate(detected_faces):
            x1, y1, x2, y2 = [int(v) for v in face.bbox]
            x1c, y1c = max(0, x1), max(0, y1)
            x2c, y2c = min(w, x2), min(h, y2)
            crop = img[y1c:y2c, x1c:x2c]
            texture_var = self.laplacian_texture_score(crop)

            emb = face.normed_embedding
            best_student: Optional[Dict[str, Any]] = None
            best_score = -1.0
            if candidate_matrix is not None:
                compatible = candidate_matrix.shape[1] == emb.shape[0]
                if compatible:
                    scores = candidate_matrix @ emb
                    best_index = int(np.argmax(scores))
                    best_score = float(scores[best_index])
                    best_student = valid_candidates[best_index]

            bbox_pct = {
                "x": round((x1c / w) * 100, 1),
                "y": round((y1c / h) * 100, 1),
                "w": round(((x2c - x1c) / w) * 100, 1),
                "h": round(((y2c - y1c) / h) * 100, 1),
            }

            if best_student and best_score >= max(0.45, confidence_threshold - 0.14):
                sid = int(best_student["student_id"])
                matched_counts[sid] = matched_counts.get(sid, 0) + 1

            raw_matches.append(
                {
                    "idx": idx,
                    "bbox": bbox_pct,
                    "texture_var": texture_var,
                    "best_student": best_student,
                    "best_score": max(0.0, best_score),
                }
            )

        duplicate_warnings: List[str] = []
        duplicate_sids = {sid for sid, cnt in matched_counts.items() if cnt > 1}
        for sid in duplicate_sids:
            st = next((c for c in valid_candidates if int(c["student_id"]) == sid), None)
            if st:
                duplicate_warnings.append(
                    f"Student {st['full_name']} matched {matched_counts[sid]} face detections."
                )

        proposals: List[Dict[str, Any]] = []
        matched_ids: set[int] = set()
        unknown_idx = 0

        for item in raw_matches:
            idx = item["idx"]
            best_student = item["best_student"]
            best_score = item["best_score"]
            texture_var = item["texture_var"]

            is_dup = False
            if best_student and best_score >= confidence_threshold:
                sid = int(best_student["student_id"])
                is_dup = sid in duplicate_sids
                if not is_dup:
                    matched_ids.add(sid)
                category = "DUPLICATE_CANDIDATE" if is_dup else "RECOGNIZED"
                proposed_status = "NEEDS_VERIFICATION" if is_dup else "PRESENT"
            elif best_student and best_score >= max(0.45, confidence_threshold - 0.14):
                sid = int(best_student["student_id"])
                is_dup = sid in duplicate_sids
                category = "DUPLICATE_CANDIDATE" if is_dup else "UNCERTAIN"
                proposed_status = "NEEDS_VERIFICATION"
            else:
                unknown_idx += 1
                category = "UNKNOWN"
                proposed_status = "NEEDS_VERIFICATION"

            liveness_status = "NOT_APPLICABLE_STILL"
            liveness_note = (
                "Single still classroom photo: face similarity only. "
                "Still images cannot verify physical liveness or prevent replay attacks."
            )
            if texture_var < 28.0:
                liveness_status = "UNCERTAIN"
                liveness_note = (
                    f"Low facial texture sharpness (Laplacian={texture_var:.1f}); "
                    "flagged for manual presentation-attack review."
                )
                proposed_status = "NEEDS_VERIFICATION"
            elif liveness_mode == "ACTIVE_CHALLENGE":
                if two_frame_result is None:
                    liveness_status = "UNCERTAIN"
                    liveness_note = "Active challenge requested without baseline challenge frame."
                    proposed_status = "NEEDS_VERIFICATION"
                elif two_frame_result["passed"]:
                    liveness_status = "PASSED"
                    liveness_note = two_frame_result["note"]
                else:
                    liveness_status = "FAILED"
                    liveness_note = two_frame_result["note"]
                    proposed_status = "NEEDS_VERIFICATION"

            proposals.append(
                {
                    "detectionId": f"face_{idx + 1}",
                    "matchedStudentId": best_student["student_id"]
                    if category != "UNKNOWN" and best_student
                    else None,
                    "usn": best_student["usn"]
                    if category != "UNKNOWN" and best_student
                    else None,
                    "studentName": best_student["full_name"]
                    if category != "UNKNOWN" and best_student
                    else f"Unrecognized Face #{unknown_idx}",
                    "confidence": round(best_score, 2),
                    "proposedStatus": proposed_status,
                    "matchCategory": category,
                    "isDuplicateCandidate": is_dup,
                    "boundingBox": item["bbox"],
                    "livenessStatus": liveness_status,
                    "livenessNote": liveness_note,
                }
            )

        absent_candidates = [
            {
                "studentId": c["student_id"],
                "usn": c["usn"],
                "studentName": c["full_name"],
                "proposedStatus": "NEEDS_VERIFICATION",
            }
            for c in enrolled_embeddings
            if c["student_id"] not in matched_ids
        ]

        return {
            "engineMode": "PYTHON_AI",
            "engineBanner": "Live Python FastAPI + InsightFace (ArcFace) + MediaPipe FaceMesh inference.",
            "livenessDisclosure": (
                "Single still classroom photos establish face similarity only; "
                "individual active liveness verification checks motion across two distinct frames and uncertain detections "
                "remain Needs Verification until confirmed by the teacher."
            ),
            "detectedFaceCount": len(proposals),
            "recognizedCount": sum(1 for p in proposals if p["matchCategory"] == "RECOGNIZED"),
            "uncertainCount": sum(1 for p in proposals if p["matchCategory"] == "UNCERTAIN"),
            "unknownCount": sum(1 for p in proposals if p["matchCategory"] == "UNKNOWN"),
            "duplicateWarnings": duplicate_warnings,
            "proposals": proposals,
            "absentCandidates": absent_candidates,
        }
