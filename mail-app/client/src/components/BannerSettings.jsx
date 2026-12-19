import { useState } from "react";
import { ImagePlus } from "lucide-react";
import { errorMessage } from "../api/http";

export default function BannerSettings({ title, description, image, onSave }) {
  const [pending, setPending] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = pending === undefined ? image : pending;

  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 1024 * 1024
    ) {
      setError("Choose a PNG, JPEG or WebP image up to 1 MB.");
      return;
    }
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      const reader = new FileReader();
      const data = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      setPending(data);
    } catch {
      setError("This image could not be opened.");
    } finally {
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSave(pending);
      setPending(undefined);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="settings-card panel banner-settings" onSubmit={save}>
      <h2>
        <ImagePlus size={20} /> {title}
      </h2>
      <p>{description}</p>
      {preview ? (
        <img
          className="banner-settings-preview"
          src={preview}
          alt={title + " preview"}
        />
      ) : (
        <div className="banner-placeholder">
          <ImagePlus size={25} />
          <span>No banner configured</span>
        </div>
      )}
      <label className="field">
        Upload banner
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={choose}
        />
        <small>
          PNG, JPEG or WebP, up to 1 MB. A wide image works best (1200 × 400
          px).
        </small>
      </label>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      <div className="banner-settings-actions">
        <button className="primary" disabled={busy || pending === undefined}>
          Save banner
        </button>
        {preview && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => setPending(null)}
          >
            Remove banner
          </button>
        )}
        {pending !== undefined && (
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => {
              setPending(undefined);
              setError("");
            }}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
