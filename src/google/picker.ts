import { FLOW_CLIENT } from "@/flow";

interface PickerSelectResponse {
  pickerUri: string;
}

function isPickerSelectResponse(value: unknown): value is PickerSelectResponse {
  if (typeof value !== "object" || value === null) return false;
  return typeof (value as Record<string, unknown>).pickerUri === "string";
}

export async function openPhotoPicker(albumId?: string): Promise<void> {
  const fields = albumId ? { albumId } : {};
  const response = await FLOW_CLIENT.sendMessageRequest(
    "google.picker.select",
    fields,
  );
  if (!isPickerSelectResponse(response)) {
    throw new Error("Invalid picker response");
  }
  window.open(`${response.pickerUri}/autoclose`);
}
