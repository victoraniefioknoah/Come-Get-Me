# Local identity-analysis models

These model files run on the application server; face and document images are not sent to model vendors.

| File | Source and pinned revision | License |
| --- | --- | --- |
| `minifasnet.onnx` | [facenox/face-antispoof-onnx](https://github.com/facenox/face-antispoof-onnx), `2f8dd93dd0fd9d120f08e83d9020719f67ffdb68`, `models/best/98.20/best_model.onnx` | Apache-2.0 |
| `yunet.onnx` | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo), `48b10fa505aeb51fbd127fc60a5c660040e823b7`, YuNet 2023mar | MIT |
| `sface.onnx` | [opencv/opencv_zoo](https://github.com/opencv/opencv_zoo), `48b10fa505aeb51fbd127fc60a5c660040e823b7`, SFace 2021dec | Apache-2.0 |

The accompanying `LICENSE-*.txt` files retain the upstream license notices. OCR uses the locally installed Tesseract.js English trained data.

All automated findings are advisory and require an authorized human decision. A face landmark or pose result is not proof of physical presence. The presentation-attack model is not independently validated by this project, and upstream benchmark claims are not represented as this application's accuracy. Face similarity is a model score, not a probability or identity decision. Unreadable, uncertain, or inconsistent evidence remains pending for human review.
