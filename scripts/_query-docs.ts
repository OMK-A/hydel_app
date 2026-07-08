import { PrismaClient } from '@prisma/client';
const p = new PrismaClient();
Promise.all([
  p.proformaInvoice.findMany({ orderBy: { createdAt: 'desc' } }),
  p.commercialProposal.findMany({ orderBy: { createdAt: 'desc' } }),
]).then(([inv, prop]) => {
  console.log('ProformaInvoice rows:', JSON.stringify(inv, null, 2));
  console.log('CommercialProposal rows:', JSON.stringify(prop, null, 2));
}).catch(e => console.error('ERROR:', e)).finally(() => p.$disconnect());
