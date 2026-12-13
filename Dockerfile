FROM node:22-alpine AS ui
WORKDIR /ui
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.11-slim
RUN apt-get update && apt-get install -y \
    vlc \
    espeak-ng \
    alsa-utils \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -u 1000 mony && usermod -aG audio mony

WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/*.py ./
COPY --from=ui /ui/dist /app/static

USER mony
EXPOSE 8000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
