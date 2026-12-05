// The CMS field is untrusted JSON. Keep only complete blocks the site can render.
const slug = /^[a-z][a-z0-9-]{0,63}$/;
const rowKinds = new Set(["price-range", "timeline", "do-skip-hand-off", "comparison", "vendor-cards"]);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" && value.trim() && value.length <= 4000;
const list = (value, check) => Array.isArray(value) && value.length > 0 && value.length <= 100 && value.every(check);
const fields = (value, keys) => object(value) && keys.every(key => text(value[key]));

function imageCatalog(assets) {
  const urls = new Map();
  for (const asset of assets) {
    if (asset?.kind !== "image" || !text(asset.publicUrl)) continue;
    let url;
    try { url = new URL(asset.publicUrl); } catch { continue; }
    if (url.protocol !== "https:" || url.username || url.password) continue;
    for (const key of [asset.key, asset.id, asset.publicUrl]) if (key) urls.set(key, url.href);
  }
  return urls;
}

function supported(kind, data, images) {
  if (kind === "persona-take" || kind === "wrong-fit") return text(data.text);
  if (rowKinds.has(kind)) return list(data.rows, row => fields(row, ["label", "value"]));
  if (kind === "checklist" || kind === "printable-sheet") return list(data.items, text);
  if (kind === "decision-tree") return text(data.question) && list(data.choices, choice => fields(choice, ["label", "result"]));
  if (kind === "calculator" && Object.hasOwn(data, "operation")) {
    return data.operation === "divide" && fields(data, ["numeratorLabel", "denominatorLabel", "unit"])
      && Object.keys(data).length === 4;
  }
  if (kind === "calculator") {
    if (!fields(data, ["inputLabel", "unit"]) || !list(data.rows, row =>
      object(row) && Number.isFinite(row.min) && Number.isFinite(row.max) && row.min <= row.max && text(row.result))) return false;
    const ordered = [...data.rows].sort((a, b) => a.min - b.min);
    return ordered.every((row, index) => index === 0 || row.min > ordered[index - 1].max);
  }
  const validImage = value => fields(value, ["media", "caption"]) && images.has(value.media);
  if (kind === "project-figure") return validImage(data);
  if (kind === "gallery" || kind === "before-after") {
    return list(data.images, validImage) && (kind !== "before-after" || data.images.length === 2);
  }
  return false;
}

export function articleBlocks(value, assets = []) {
  if (!Array.isArray(value)) return [];
  const images = imageCatalog(assets);
  const seen = new Set();
  return value.slice(0, 32).flatMap(block => {
    if (!fields(block, ["id", "kind", "title"]) || !slug.test(block.id) || seen.has(block.id)
      || !object(block.data) || !supported(block.kind, block.data, images)) return [];
    seen.add(block.id);
    const photos = block.kind === "project-figure" ? [block.data] : ["gallery", "before-after"].includes(block.kind) ? block.data.images : [];
    return [{ ...block, photos: Array.isArray(photos) ? photos.map(photo => ({ url: images.get(photo.media), caption: photo.caption })) : [] }];
  });
}
