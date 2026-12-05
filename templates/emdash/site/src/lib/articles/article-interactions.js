const completed = new WeakSet();
function track(section, name) {
  if (!section.dataset.pieceId || !/^[a-f0-9]{64}$/.test(section.dataset.articleRevision ?? "")) return;
  section.dispatchEvent(new CustomEvent("timds:article-block", { bubbles: true, detail: {
    name, piece_id: section.dataset.pieceId, article_revision: section.dataset.articleRevision,
    block_id: section.dataset.articleBlock, placement: "after_body"
  }}));
}
function complete(node) {
  const section = node.closest("[data-article-block]");
  if (section && !completed.has(section)) {
    completed.add(section);
    track(section, "article_tool_complete");
  }
}
if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      track(entry.target, "article_block_impression");
      observer.unobserve(entry.target);
    }
  });
  document.querySelectorAll("[data-article-block]").forEach(el => observer.observe(el));
}
document.addEventListener("toggle", event => {
  const node = event.target;
  if (node instanceof HTMLDetailsElement && node.open && node.closest('[data-block-kind="decision-tree"], [data-block-kind="vendor-cards"], [data-block-kind="before-after"]')) complete(node);
}, true);
document.addEventListener("change", event => {
  const node = event.target;
  if (node instanceof HTMLInputElement && node.type === "checkbox") {
    const block = node.closest("[data-article-block]");
    if (block && !block.querySelector("input:not(:checked)")) complete(node);
  }
});
if (!customElements.get("article-range-lookup")) customElements.define("article-range-lookup", class extends HTMLElement {
  connectedCallback() { this.addEventListener("input", this.lookup); }
  disconnectedCallback() { this.removeEventListener("input", this.lookup); }
  lookup = () => {
    const input = this.querySelector("input");
    const output = this.querySelector("output");
    if (!input || !output) return;
    const value = input.valueAsNumber;
    const row = [...this.querySelectorAll("tr[data-min]")].find(
      row => value >= Number(row.dataset.min) && value <= Number(row.dataset.max)
    );
    if (row) complete(this);
    output.textContent = input.value ? row?.cells[1]?.textContent || "No result for that amount. See the ranges below." : "";
  };
});
if (!customElements.get("article-print-sheet")) customElements.define("article-print-sheet", class extends HTMLElement {
  connectedCallback() { this.addEventListener("click", this.printSheet); }
  disconnectedCallback() { this.removeEventListener("click", this.printSheet); }
  printSheet = () => {
    const sheet = this.closest("section");
    if (!sheet) return;
    complete(this);
    sheet.dataset.printArticleSheet = "";
    window.addEventListener("afterprint", () => { delete sheet.dataset.printArticleSheet; }, { once: true });
    window.print();
  };
});
if (!customElements.get("article-divide-amount")) customElements.define("article-divide-amount", class extends HTMLElement {
  connectedCallback() { this.addEventListener("input", this.calculate); }
  disconnectedCallback() { this.removeEventListener("input", this.calculate); }
  calculate = () => {
    const [amount, count] = this.querySelectorAll("input");
    const output = this.querySelector("output");
    if (!amount || !count || !output) return;
    const total = amount.valueAsNumber;
    const parts = count.valueAsNumber;
    if (amount.validity.badInput || amount.value && (!Number.isFinite(total) || total <= 0)) {
      output.textContent = "Enter a daily amount greater than zero.";
    } else if (count.validity.badInput || count.value && (!Number.isSafeInteger(parts) || parts < 1)) {
      output.textContent = "Enter a whole number of meals greater than zero.";
    } else if (!amount.value || !count.value) {
      output.textContent = "Enter both amounts to calculate.";
    } else {
      const result = new Intl.NumberFormat("en", { maximumSignificantDigits: 6 }).format(total / parts);
      output.textContent = result + " " + this.dataset.unit;
      complete(this);
    }
  };
});
