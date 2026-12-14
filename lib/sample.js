'use strict';
// A made-up Shopify coffee store, "Northfield Coffee Supply", with 14 ended tests and 12 months of revenue (Dec 2025 to Nov 2026).
// Lifts are revenue per visitor against control, in percent, with the 95% range. reach is the share of store revenue
// the test's shoppers or products account for. No real store or test data.
const TESTS = `id,name,type,page,started,ended,lift,low,high,profit_low,reach,rolled_out,reverted,notes
T01,Exit-intent popup: 10% off first order,offer,sitewide popup,2025-11-03,2025-11-24,1.1,0.1,2.1,,0.55,2025-12-01,,
T02,Free shipping threshold $60 to $75,shipping,cart,2026-02-02,2026-02-27,4.1,1.2,7.0,,1.0,2026-03-02,,
T03,Reviews above the fold on product pages,content,product page,2026-01-12,2026-02-06,2.2,0.4,4.0,,0.85,2026-02-09,,
T04,Starter Kit price $48 to $54,price,product page: Starter Kit,2026-03-02,2026-04-03,6.8,2.1,11.5,4.0,0.22,2026-04-06,,
T05,"Spend $100, get 10% off (sitewide banner)",offer,sitewide banner,2026-04-13,2026-05-15,3.4,0.6,6.2,,1.0,2026-05-18,,
T06,Sticky add-to-cart on mobile product pages,content,product page,2026-05-18,2026-06-12,1.9,0.2,3.6,,0.85,2026-06-15,,
T07,Express pay buttons first in checkout,checkout,checkout,2026-06-01,2026-06-26,1.5,-0.8,3.8,,1.0,2026-07-01,,
T08,Grinder upsell after purchase at 15% off,post-purchase,thank-you page,2026-06-22,2026-07-24,2.8,1.0,4.6,,1.0,,,
T09,Subscription first order 20% off instead of 10%,offer,subscription page,2026-07-06,2026-07-31,5.2,0.9,9.5,-1.5,0.30,2026-08-03,,
T10,Free-shipping progress bar in the cart drawer,content,cart,2026-08-10,2026-09-04,2.4,0.5,4.3,,1.0,2026-09-08,,
T11,Whole bean 12 oz price $16 to $17,price,collection: whole bean,2025-12-08,2026-01-09,3.0,0.8,5.2,,0.35,2026-01-12,2026-06-01,Went back to $16 after the supplier change
T12,Coffee quiz link on collection pages,content,collection pages,2026-09-14,2026-10-09,-2.1,-3.9,-0.3,,0.6,,,
T13,Homepage hero: gift guide instead of bestsellers,content,homepage,2026-10-19,2026-10-27,2.6,0.3,4.9,,0.40,2026-10-28,,
T14,Free gift with orders over $90,offer,cart,2026-11-03,2026-11-20,3.9,1.4,6.4,,1.0,2026-11-21,,
`;
const REVENUE = `month,revenue
2025-12,820000
2026-01,410000
2026-02,395000
2026-03,430000
2026-04,445000
2026-05,470000
2026-06,455000
2026-07,440000
2026-08,465000
2026-09,480000
2026-10,520000
2026-11,910000
`;
const MERCHANT = 'Northfield Coffee Supply';
const TARGET = 60000;
// A stored reading of which tests pull the same lever, used for this sample when no model key is set.
const GROUPS = [
  { lever: 'Order value threshold', test_ids: ['T02', 'T05', 'T10', 'T14'], why: 'All four push shoppers past a spend level: the free shipping threshold, its progress bar, the spend-$100 discount and the free gift over $90.' },
  { lever: 'Product page layout', test_ids: ['T03', 'T06'], why: 'Both change how the same product page persuades the same shoppers.' },
  { lever: 'First-order discount', test_ids: ['T01', 'T09'], why: 'Both give new customers a discount on their first order, so they partly win the same shoppers.' },
  { lever: 'Starter Kit price', test_ids: ['T04'], why: 'A price change on one product.' },
  { lever: 'Whole bean price', test_ids: ['T11'], why: 'A price change on one collection.' },
];
module.exports = { TESTS, REVENUE, MERCHANT, TARGET, GROUPS };
