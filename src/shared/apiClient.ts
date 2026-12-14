export const CHUNKED_UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MB per request (< 32 MB Cloud Run HTTP limit)

export function parseJsonText<T = Record<string, unknown>>(rawText: string, status: number): T {
  const trimmed = rawText.trim();
  if (!trimmed) {
    if (status >= 200 && status < 300) {
      return {} as T;
    }
    throw new Error(`Máy chủ phản hồi rỗng (HTTP ${status}).`);
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const lowerStart = trimmed.slice(0, 64).toLowerCase();
    if (lowerStart.startsWith('<!doctype') || lowerStart.startsWith('<html') || trimmed.startsWith('<')) {
      if (status === 413) {
        throw new Error(
          'Dung lượng gói hoặc tệp vượt quá giới hạn một lượt truyền của máy chủ (HTTP 413). Vui lòng thử lại.'
        );
      }
      if (status === 401 || status === 403) {
        throw new Error(`Phiên truy cập máy chủ đã hết hạn hoặc cần xác thực lại (HTTP ${status}). Hãy tải lại trang.`);
      }
      if (status === 404) {
        throw new Error('Không tìm thấy đường dẫn API trên máy chủ (HTTP 404).');
      }
      if (status === 502 || status === 503 || status === 504) {
        throw new Error(
          `Máy chủ đang khởi động lại hoặc quá thời gian xử lý (HTTP ${status}). Vui lòng thử lại sau vài giây.`
        );
      }
      throw new Error(
        `Máy chủ trả về trang HTML thay vì dữ liệu JSON (HTTP ${status}). Vui lòng tải lại trang hoặc thử lại.`
      );
    }
    throw new Error(`Phản hồi từ máy chủ không phải JSON hợp lệ (HTTP ${status}).`);
  }
}

export async function parseJsonResponse<T = Record<string, unknown>>(res: Response): Promise<T> {
  const rawText = await res.text();
  return parseJsonText<T>(rawText, res.status);
}

export async function fetchJson<T = Record<string, unknown>>(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallbackError = 'Yêu cầu máy chủ thất bại.'
): Promise<T> {
  const res = await fetch(input, init);
  const data = await parseJsonResponse<T & { error?: string }>(res);
  if (!res.ok) {
    throw new Error(data?.error || `${fallbackError} (HTTP ${res.status})`);
  }
  return data;
}

export async function uploadFileSmart<T = Record<string, unknown>>(
  url: string,
  file: File,
  extraFields?: Record<string, string>,
  fileFieldName = 'file'
): Promise<T> {
  if (file.size <= CHUNKED_UPLOAD_CHUNK_BYTES) {
    const form = new FormData();
    if (extraFields) {
      for (const [key, value] of Object.entries(extraFields)) {
        if (value !== undefined) form.append(key, value);
      }
    }
    form.append(fileFieldName, file);
    const res = await fetch(url, { method: 'POST', body: form });
    const data = await parseJsonResponse<T & { error?: string }>(res);
    if (!res.ok) {
      throw new Error(data?.error || `Tải "${file.name}" thất bại (HTTP ${res.status}).`);
    }
    return data;
  }

  const chunkSize = CHUNKED_UPLOAD_CHUNK_BYTES;
  const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));

  const initRes = await fetchJson<{ uploadId: string; chunkSize: number }>('/api/uploads/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      totalSize: file.size,
      totalChunks,
      chunkSize,
    }),
  });

  const { uploadId } = initRes;
  try {
    for (let index = 0; index < totalChunks; index += 1) {
      const start = index * chunkSize;
      const end = Math.min(file.size, start + chunkSize);
      const chunkForm = new FormData();
      chunkForm.append('chunk', file.slice(start, end), `${file.name}.part${index}`);

      await fetchJson<{ ok: boolean }>(`/api/uploads/${encodeURIComponent(uploadId)}/chunk?index=${index}`, {
        method: 'POST',
        body: chunkForm,
      });
    }

    return await fetchJson<T>(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(extraFields || {}),
        uploadId,
        originalFileName: file.name,
        totalSize: file.size,
      }),
    });
  } catch (err) {
    await fetch(`/api/uploads/${encodeURIComponent(uploadId)}`, { method: 'DELETE' }).catch(() => undefined);
    throw err;
  }
}
