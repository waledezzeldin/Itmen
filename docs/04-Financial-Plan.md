# Financial plan and profit expectation — Itmen (اطمّن)

Model period: January 2027 – December 2029 (36 months), USD. Full model with formulas: `Financial Plan - Care Circle App.xlsx` (change the scenario in `Assumptions!B4` or any blue input).

> All prices, growth rates and costs are planning assumptions to be tested with doctors; they are not market data.

## 1. Scenario results

| USD | Conservative | Base | Optimistic |
|---|---|---|---|
| Revenue 2027 | 3k | 15k | 48k |
| Revenue 2028 | 34k | 154k | 508k |
| Revenue 2029 | 94k | 384k | 1.2M |
| Operating profit (EBITDA) 2029 | (180k) | 64k | 767k |
| Annual run-rate, Dec 2029 | 119k | 481k | 1.48M |
| First month with operating profit | Not within 3 years | Mar 2029 | May 2028 |
| Outside investment needed (+20% buffer) | 733k | 226k | 49k |
| Gross margin (3 years) | 68% | 77% | 82% |

The conservative case keeps the same spending; in practice slower growth means delaying the UAE and KSA hires.

## 2. Base scenario by year

| USD | 2027 | 2028 | 2029 |
|---|---|---|---|
| Revenue | $14,564 | $153,646 | $384,456 |
| Doctor subscriptions — Egypt | $7,759 | $32,216 | $48,805 |
| Doctor subscriptions — UAE | $6,444 | $56,315 | $94,182 |
| Doctor subscriptions — KSA | $0 | $46,345 | $123,158 |
| Patient Premium | $362 | $3,020 | $5,811 |
| B2B contracts | $0 | $15,750 | $112,500 |
| Variable costs | $10,108 | $46,729 | $68,478 |
| Gross profit | $4,457 | $106,916 | $315,978 |
| Fixed costs (team, overhead, one-time) | $205,700 | $252,000 | $252,000 |
| Operating profit (EBITDA) | ($201,243) | ($145,084) | $63,978 |
| Cash at year end (no outside investment) | ($41,243) | ($186,327) | ($122,349) |
| Active doctors at year end | 65 | 178 | 256 |
| Active patients at year end | 742 | 2,046 | 2,950 |
| Monthly revenue in December | $4,334 | $21,956 | $40,061 |
| Annual run-rate in December | $52,004 | $263,475 | $480,736 |
| EBITDA margin | -1382% | -94% | 17% |

## 3. Key assumptions

### Scenario levers

| Lever | Conservative | Base | Optimistic |
|---|---|---|---|
| Egypt: new doctors joining per month | 3 | 6 | 10 |
| UAE: new doctors joining per month | 1 | 3 | 5 |
| KSA: new doctors joining per month | 2 | 4 | 8 |
| Monthly doctor churn | 4% | 3% | 2% |
| Egypt: active patients per doctor (mature) | 8 | 12 | 18 |
| UAE: active patients per doctor (mature) | 6 | 10 | 15 |
| KSA: active patients per doctor (mature) | 8 | 12 | 18 |
| Egypt: price per active patient / month | $2.50 | $3.00 | $4.00 |
| UAE: price per active patient / month | $12.00 | $15.00 | $18.00 |
| KSA: price per active patient / month | $12.00 | $15.00 | $18.00 |
| Patients buying Premium | 2% | 5% | 8% |
| New B2B contracts per year (hospitals, insurers, employers) | 1 | 3 | 5 |
| Win competition grant? (1 = yes, 0 = no) | 0 | 1 | 1 |

### Fixed assumptions

| Item | Value | Note |
|---|---|---|
| Egypt launch month (1 = Jan 2027) | 4 | Pilot with partner psychiatrist Jan–Mar, paid launch Apr 2027 |
| UAE launch month | 7 | After competition final (May 2027) and UAE data residency setup |
| KSA launch month | 13 | Jan 2028, after PDPL/SFDA work |
| Months for a country to reach mature patients per doctor | 6 | Linear ramp from launch |
| Egypt: Premium price / month | $1.80 | ≈ 90 EGP |
| UAE: Premium price / month | $6.00 | ≈ 22 AED |
| KSA: Premium price / month | $6.00 | ≈ 22 SAR |
| B2B contracts start month | 19 | Jul 2028, needs outcome data from year 1 |
| B2B contract value / month | $3,000 | Assumption: one hospital or insurer program |
| LLM cost per active patient / month | $0.60 | Assumption: 5 questions/day + weekly summary on a fast model; chat capped |
| Cloud cost per active patient / month | $0.15 | Firebase / hosting, assumption |
| Messaging cost per active patient / month | $0.20 | SMS / WhatsApp to relatives, OTPs; assumption |
| Payment & processing fees (% of revenue) | 4% | Assumption |
| Egypt: acquisition cost per new doctor | $40 | Visits, demos, events; assumption |
| UAE: acquisition cost per new doctor | $250 | Assumption |
| KSA: acquisition cost per new doctor | $250 | Assumption |
| Founder capital (month 1) | $10,000 | Assumption — change to your number |
| Competition grant amount | $150,000 | Dubai Chamber Create AI Agents: USD 150k per category winner |
| Grant received in month | 6 | Grand final first week of May 2027 |
| FX: EGP per USD (display only) | 50 | Assumption — update |
| FX: AED per USD (display only) | 3.6725 | Pegged |
| FX: SAR per USD (display only) | 3.75 | Pegged |

### Team (monthly cost)

| Item | Month | Amount | Note |
|---|---|---|---|
| Founder / CTO (you) | 4 | $1,500 | Token salary from launch; assumption |
| Full-stack developer (Egypt) | 2 | $1,500 | Assumption |
| Second developer (Egypt) | 10 | $1,500 | Assumption |
| Clinical lead — partner psychiatrist (part-time) | 1 | $700 | Assumption; could be equity instead |
| UI/UX designer (contract) | 1 | $400 | Assumption |
| Customer success & support (Egypt) | 4 | $600 | Assumption |
| Sales — Egypt | 4 | $600 | Assumption |
| Business development — UAE | 7 | $5,000 | Assumption; could be partly commission |
| Business development — KSA | 13 | $5,000 | Assumption |
| Data protection / compliance consultant | 4 | $800 | Assumption |

### Overhead (monthly)

| Item | Month | Amount | Note |
|---|---|---|---|
| Software tools & subscriptions | 1 | $300 | Assumption |
| Base cloud & monitoring | 1 | $200 | Assumption |
| Accounting | 4 | $300 | Assumption |
| Marketing & brand | 4 | $1,000 | Assumption |
| UAE company licence & office (prorated) | 6 | $800 | Assumption |
| Insurance (professional liability, cyber) | 4 | $300 | Assumption |

### One-time costs

| Item | Month | Amount | Note |
|---|---|---|---|
| Egypt: data protection licence + legal | 3 | $8,000 | PDPL licence from PDPC; assumption |
| UAE: company setup, legal, in-country data hosting | 6 | $25,000 | Federal Law 2/2019 health data localisation; assumption |
| Quality & risk docs (ISO 14971 / IEC 62304) | 10 | $15,000 | Needed if classed as medical device software; assumption |
| KSA: legal, PDPL, SFDA assessment | 12 | $30,000 | Assumption |
| Security penetration test (yearly) | 9 | $6,000 | Assumption |
| Security penetration test (yearly) | 21 | $6,000 | Assumption |
| Security penetration test (yearly) | 33 | $6,000 | Assumption |

## 4. What this means

- **The first two years lose money**, which is normal for health SaaS. The biggest costs are the team and legal/compliance, not servers or AI.
- **Gross margin is high (~77% in the base case)**: once fixed costs are covered, each extra active user is mostly profit.
- **UAE and KSA drive profit.** Egypt is the market for learning and clinical validation; its price is about five times lower.
- **The grant alone is not enough** in the base case: plan a pre-seed round of about USD 200–250k in 2028. Reaching the final and pilot data from Egypt will make it easier.
- **Test two numbers first:** how much a doctor will pay per active user per month, and how many users per doctor actually stay active. The first three months with the clinical consultant and colleagues will show both.
