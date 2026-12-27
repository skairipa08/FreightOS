// Count decoded bytes, including chunked and compressed responses.
export async function providerJson(response: Response, limit = 10 * 1024 * 1024): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('EMPTY_PROVIDER_RESPONSE');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    if (Number(response.headers.get('content-length')) > limit) throw new Error('PROVIDER_RESPONSE_TOO_LARGE');
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) throw new Error('PROVIDER_RESPONSE_TOO_LARGE');
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    // A JSON syntax error can include a fragment of a location or credential.
    throw new Error(error instanceof Error && error.message === 'PROVIDER_RESPONSE_TOO_LARGE'
      ? 'PROVIDER_RESPONSE_TOO_LARGE' : 'INVALID_PROVIDER_RESPONSE');
  } finally {
    reader.releaseLock();
  }
}
