from mathgen.gen.generate import MathProblemGenerator
from mathgen.gen.mathproblem import MathProblemModel
from utils.jinja import render_template


class NumberSenseTestGenerator:
    def __init__(self, title="Number Sense Test"):
        self.title = title

    def generate(self):
        models = [
            MathProblemModel(
                name="test",
                code="\n".join(
                    [
                        "@var a = rand(30, 100)",
                        "@var b = rand(30, 100)",
                        "@question {a} \\times {b}",
                        "@answer {a * b}",
                    ]
                ),
            ),
            MathProblemModel(
                name="test",
                code="\n".join(
                    [
                        "@var a = rand(30, 100)",
                        "@var b = rand(30, 100)",
                        "@question {a} \\times {b}",
                        "@answer {a * b}",
                    ]
                ),
                units="$\\text{in}^3$",
            ),
        ]
        self.questions = MathProblemGenerator.generate_multiple(models, 80, seed=0)

        for question in self.questions:
            if question.question[0] == "$" and question.question[-1] == "$":
                question.question = question.question[:-1] + "=$"

    def as_html(self) -> str:
        return render_template(
            "quiz/numbersense.html", title=self.title, questions=self.questions
        )
