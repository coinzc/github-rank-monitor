# Personal WeChat Mini Program Compliance Boundaries

This product targets public launch under an individual (personal) WeChat Mini Program entity rather than an enterprise entity. Because of WeChat's personal-entity policies and audit rules, we deliberately omit `<web-view>` external GitHub links, full in-app README rendering, GitHub OAuth account linking, UGC comments/community features, and overt "AI generation/chat" branding in the UI.

## Considered Options

- **Enterprise entity Mini Program**: unlocks `<web-view>` and broader categories, but requires a registered company and higher compliance overhead for a solo developer.
- **Personal preview / private-only version**: avoids public review, but prevents sharing the Mini Program publicly with other developers.

## Consequences

- Repository detail pages focus on high-density structured Chinese **Brief** cards, historical rank/star charts, one-tap GitHub URL copy, and native WeChat sharing rather than embedding GitHub pages.
- **Brief** copy is presented as editorial project overviews rather than interactive AI generation to avoid AIGC/deep-synthesis filing friction.
