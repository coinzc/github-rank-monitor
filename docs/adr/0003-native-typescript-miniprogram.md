# Native TypeScript WeChat Mini Program

We build the client using the native WeChat Mini Program framework with TypeScript, WXML, and WXSS rather than a cross-platform framework like Taro or uni-app. Since this product is designed specifically around WeChat Mini Program workflows and maintained by a solo developer, native tooling gives the smallest bundle size, zero cross-compiler quirks, and the cleanest debugging experience in WeChat DevTools.

## Considered Options

- **Taro (React + TypeScript)**: familiar React mental model and multi-platform potential, but introduces build-chain complexity, runtime overhead, and occasional WeChat-specific component edge cases.
- **uni-app (Vue 3 + TypeScript)**: strong cross-platform ecosystem, but unnecessary abstraction when WeChat Mini Program is the sole target.

## Consequences

- UI components and state management follow native WeChat Mini Program conventions directly.
- Expanding to H5 or other mini-program platforms later would require a separate frontend or migration.
