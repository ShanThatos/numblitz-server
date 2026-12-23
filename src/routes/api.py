from typing import Optional

from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import HTMLResponse
from playwright.async_api import async_playwright

from config.clients import SupabaseAsyncClientDep
from mathgen.gen.generate import MathProblemGenerator
from mathgen.gen.test import NumberSenseTestGenerator
from utils.mathgen import collect_models

router = APIRouter(prefix="/api")


@router.get("/")
def index():
    return {"message": "lol hi what are you doing here?"}


@router.get("/generate/model/{model_name}")
async def generate(
    supabase: SupabaseAsyncClientDep,
    model_name: str,
    amount: int = 10,
    seed: Optional[int] = None,
):
    print(f"Generating {amount} problems for {model_name}")
    models = await collect_models(supabase, model_name)
    if not models:
        raise HTTPException(status_code=404, detail="Model not found")

    problems = MathProblemGenerator.generate_multiple(models.values(), amount, seed)
    return {"problems": problems}


@router.get("/test")
async def test(html: bool = False):
    if html:
        quiz_generator = NumberSenseTestGenerator()
        quiz_generator.generate()
        html_content = quiz_generator.as_html()

        return HTMLResponse(content=html_content, status_code=200)

    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page()
        await page.goto("http://localhost:8000/api/test?html=true")
        pdf_content = await page.pdf(format="A4")
        await browser.close()

    return Response(
        content=pdf_content,
        media_type="application/pdf",
        headers={"Content-Disposition": "inline; filename=generated.pdf"},
        status_code=200,
    )
