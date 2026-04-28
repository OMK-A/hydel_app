This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Document generation

Sales can generate two PDF documents from an order's detail page: a
**Bon d'Achat** (formerly Proposition Commerciale, `HYD-BA-…`) — the
purchase voucher the client signs to commit to buying — and a **Facture
Pro-forma** (`HYD-FP-…`). Both share the same template and form; the Bon
d'Achat additionally carries a two-pane signature block (HYDEL on the
left, client on the right with "Bon pour accord" and a date line). Per
HYDEL's reference proforma the documents are HT-only — no IVA breakdown,
no TTC line — and use DZD. Document numbers are global zero-padded
sequences scoped per type with a month/year tail
(`HYD-BA-000001/04/2026`). Unit prices are pre-filled from the order
item's stock price (Djawahir) when available, falling back to a
quantity-weighted average of the supplier offers Purchasing returned;
genuinely unsourced lines render "—" so Sales can complete them by hand
before sending. Generation is allowed while the order's confirmation
status is `WORKING` or `CONFIRMED_BY_CLIENT`, and is blocked once the
order is `DISMISSED`.

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
