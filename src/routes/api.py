import os
from typing import Optional

from fastapi import APIRouter, HTTPException

from config.clients import SupabaseAsyncClientDep
from mathgen.gen.generate import MathProblemGenerator
from utils.mathgen import collect_models

router = APIRouter(prefix="/api")

@router.get("/")
def index():
    return {"message": "lol hi what are you doing here?"}

@router.get("/version")
def version():
    """Which commit is running. launch.py sets these when it starts the server."""
    return {
        "commit": os.environ.get("NUMBLITZ_COMMIT") or None,
        "rolled_back_from": os.environ.get("NUMBLITZ_ROLLED_BACK_FROM") or None,
    }

@router.get("/generate/model/{model_name}")
async def generate(supabase: SupabaseAsyncClientDep, model_name: str, amount: int = 10, seed: Optional[int] = None):
    print(f"Generating {amount} problems for {model_name}")
    models = await collect_models(supabase, model_name)
    if not models:
        raise HTTPException(status_code=404, detail="Model not found")
    
    problems = MathProblemGenerator.generate_multiple(models.values(), amount, seed)
    return {"problems": problems}
