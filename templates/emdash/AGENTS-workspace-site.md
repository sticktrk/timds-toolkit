<!-- timds:emdash-site -->
## Website (`site/`)

This system's own website is the EmDash site in `site/`. It reads the
system's tokens and stylesheets directly, with no pin. Read `site/AGENTS.md`
and check the design selected in `site/astro.config.mjs` before editing.
Edit the source that renders the route. Never mirror a page between the
site and the system.

| Change | Where |
| --- | --- |
| A page or shared shell rendered directly from the selected design | The design, initially `src/designs/__DESIGN_ID__/` |
| Native Astro pages, division fragments and article templates | The site's own source in `site/src/` |
| Reusable guidance for site, PDF and collateral work | System guidance pages under `src/pages/`, listed in `src/site.json` |
| Colors, fonts, spacing, component styles | The system's tokens and `src/styles/` |
| A style the site needs that the system lacks | Added to the system in the same change; never an existing token or rule changed |
| Articles, topics, media | EmDash (its admin, REST API, or MCP server), never a commit |
| Article sections (`site/sections.json`), shared schema (`site/section-schema.json`), routes, site configuration, dependencies | `site/`, a developer change |

Run from the repository root, this checks the site both ways: it rewrites a
literal that equals one system token and lists every style the system lacks.

```bash
__CHECK_COMMAND__
```

A designer's change to the site follows the `timds-consume-design-system`
skill (`__SKILLS_PATH__timds-consume-design-system/`); porting an article
route the system does not style yet, or bringing the site's templates
forward, follows `timds-update-design-system`. The site is its own npm
package: run npm in `site/`, and never add its packages to the root
`package.json`. The workspace scaffold wrote this section and records it in
`site/.timds/emdash.json`.
<!-- /timds:emdash-site -->
