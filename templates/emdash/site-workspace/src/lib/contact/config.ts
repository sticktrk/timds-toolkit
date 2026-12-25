// Public configuration. Credentials are read from the Worker's bindings.
export const contact = {
  delivery: "test" as "test" | "production",
  // Optional private text answers, e.g. { "estimate.v1": ["service", "town"] }.
  answersByForm: {} as Record<string, string[]>,
  requireConsent: false,
  tagConsentOwner: "auto" as "auto" | "site" | "timds",
  attribution: true,
  notification: { from: "", to: "", subject: "Website contact" },
  meta: { pixelId: "", graphVersion: "", testEventCode: "" },
  ga4: { measurementId: "" },
  googleAds: { tagId: "", leadLabel: "" },
  turnstile: { required: false },
};

// The build and the Worker use the same registration and field names.
export const contactFields = new Set([
  "name", "email", "phone", "message", "analytics_consent", "marketing_consent",
  "submission_id", "form_id", "page_url", "referrer", "first_touch", "last_touch",
  "cf-turnstile-response", "article_context",
]);
export const contactFormId = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;

function answerFields(forms: Record<string, string[]>) {
  if (!forms || Object.getPrototypeOf(forms) !== Object.prototype) throw new Error("Expected an answersByForm object.");
  const registered = new Map<string, string[]>();
  for (const [id, names] of Object.entries(forms)) {
    if (!contactFormId.test(id) || !Array.isArray(names) || !names.length || names.length > 16
      || new Set(names).size !== names.length || names.some(name => typeof name !== "string"
        || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(name) || name in Object.prototype || name === "prototype" || contactFields.has(name))) {
      throw new Error("Check answersByForm. Each valid form ID takes 1 to 16 distinct, non-reserved field names.");
    }
    registered.set(id, [...names].sort());
  }
  return registered;
}
export const registeredAnswers = answerFields(contact.answersByForm);

export const browserTags = () => ({
  consentOwner: contact.tagConsentOwner,
  pixel: /^\d{5,25}$/.test(contact.meta.pixelId) ? contact.meta.pixelId : "",
  analytics: /^G-[A-Z0-9]+$/.test(contact.ga4.measurementId) ? contact.ga4.measurementId : "",
  ads: /^AW-\d+$/.test(contact.googleAds.tagId) ? contact.googleAds.tagId : "",
  lead: /^[\w-]+$/.test(contact.googleAds.leadLabel) ? contact.googleAds.leadLabel : "",
});

export function consentAllows(value: boolean | undefined, required: boolean) {
  return value === true || (!required && value !== false);
}
