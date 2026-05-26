import json
import os
import urllib.request

from dotenv import load_dotenv

load_dotenv()

api_key = os.environ["GEMINI_API_KEY"]
url = f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}"

with urllib.request.urlopen(url, timeout=30) as resp:
    data = json.loads(resp.read().decode("utf-8"))

for m in data.get("models", []):
    name = m.get("name")
    methods = m.get("supportedGenerationMethods", [])
    if "generateContent" in methods:
        print(name)
