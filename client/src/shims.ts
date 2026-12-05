// Small client helpers that replace the two utilities the UI originally
// took from the space runtime SDK. They are plain browser code with no
// platform dependency.

// Reads a Blob/File into the { dataBase64, mimeType } shape the actions
// expect for uploads (voice notes, gallery items, workspace photos).
export async function fileToBase64(
  blob: Blob,
): Promise<{ dataBase64: string; mimeType: string }> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return { dataBase64: btoa(binary), mimeType: blob.type || "" };
}

// The original build used a compile-time macro that spread per-field
// metadata (name, id, autocomplete hints) into form inputs. In this port it
// resolves to empty attribute sets: the inputs carry their own labels and
// behaviour, so nothing functional depends on the spread values.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function actionFields<T>(): any {
  const fieldSet: Record<string, unknown> = {};
  return new Proxy(fieldSet, {
    get: () =>
      new Proxy(fieldSet, {
        get: () => ({}),
      }),
  });
}
