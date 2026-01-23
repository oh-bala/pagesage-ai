// PageSage AI Reader - TTS Client
// Handles Text-to-Speech API calls

/**
 * Call ElevenLabs TTS API to generate audio from text.
 */
async function callElevenLabsTTS(provider, text) {
  const voiceId = provider.voiceId || "";
  if (!voiceId) {
    throw new Error("Voice ID is required for ElevenLabs TTS.");
  }
  
  const apiKey = provider.apiKey || "";
  if (!apiKey) {
    throw new Error("API key is required for ElevenLabs TTS.");
  }

  const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`;
  
  const headers = {
    "xi-api-key": apiKey,
    "Content-Type": "application/json"
  };

  const body = {
    text: text,
    model_id: provider.model || "eleven_multilingual_v2",
    voice_settings: {
      stability: provider.stability !== undefined ? provider.stability : 0.5,
      similarity_boost: 0.75,
      style: 0.0,
      use_speaker_boost: true
    }
  };

  // Add speed if provided
  if (provider.speed !== undefined) {
    body.voice_settings.speed = Math.max(0.25, Math.min(4.0, provider.speed));
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`ElevenLabs TTS request failed (${response.status}): ${text}`);
  }

  // Get audio blob
  const audioBlob = await response.blob();
  
  // Convert blob to data URL for easy playback
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(audioBlob);
  });
}

/**
 * Call TTS provider API based on provider type.
 */
export async function callTTSProvider(provider, text) {
  if (!provider) {
    throw new Error("No TTS provider configured.");
  }

  if (provider.type === "elevenlabs") {
    return await callElevenLabsTTS(provider, text);
  } else {
    throw new Error(`Unsupported TTS provider type: ${provider.type}`);
  }
}
