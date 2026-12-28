/** {{-300}} becomes the date 300 days before seeding. */
export const PLACEHOLDER = /\{\{(-?\d+)\}\}/g
export const SEED_DOCS = [
  { id: 'd-flat', matter_id: 'm-flat', title: 'Apartment buyer’s agreement', kind: 'contract', body: `
APARTMENT BUYER'S AGREEMENT

This agreement is made on {{-1400}} between Skyline Crest Developers LLP ("the Promoter") and Sonali Deshpande ("the Allottee").

1. Apartment
1.1 The Promoter agrees to sell Apartment 1204, Tower B, Skyline Crest, Thane for a total price of Rs. 1,12,00,000.
1.2 The Allottee has paid Rs. 11,20,000 as earnest money and shall pay the balance in line with the construction schedule.

2. Changes
2.1 The Promoter may revise the layout, specifications and common areas at its sole discretion, and the Allottee shall not object to any such change.

3. Payment
3.1 If the Allottee delays any instalment, the Allottee shall pay interest at 24% per annum on the delayed amount.
3.2 If any instalment remains unpaid for 30 days, the Promoter may cancel the allotment and forfeit the entire earnest money and all interest paid.

4. Possession
4.1 The Promoter shall endeavour to hand over possession by {{-670}}.
4.2 If possession is delayed for any reason, the Promoter shall pay compensation of Rs. 5 per square foot per month and the Allottee shall have no other claim.

5. Disputes
5.1 Any dispute shall be referred to a sole arbitrator appointed by the Promoter, whose decision shall be final.
5.2 The courts at Thane shall have jurisdiction.

6. Force majeure
6.1 The Promoter is not liable for delay caused by events beyond its reasonable control, including shortage of labour or material.
` },
  { id: 'd-msa', matter_id: 'm-brine', title: 'Cold storage services agreement, draft 2', kind: 'contract', body: `
SERVICES AGREEMENT

This agreement is made between Frostline Logistics Ltd. ("the Company") and Brinewave Foods Pvt. Ltd. ("the Supplier").

1. Services
1.1 The Supplier shall pack, label and deliver frozen goods to the Company's cold storage at Bhiwandi in the volumes set out in Schedule 1.
1.2 The Company may change the volumes in Schedule 1 without the prior consent of the Supplier and may vary the delivery windows at its sole discretion.

2. Term
2.1 The initial term is three years. The agreement shall automatically renew for further terms of three years unless either party gives notice 180 days before expiry.

3. Payment
3.1 The Company shall pay each undisputed invoice within 90 days of receipt.
3.2 The Supplier shall pay liquidated damages of 2% of the monthly fee for each day of late delivery.

4. Liability
4.1 The Supplier shall indemnify the Company against all losses of any kind, and the Supplier's liability under this agreement shall be unlimited.

5. Termination
5.1 The Company may terminate this agreement at any time without assigning any reason by giving 7 days' notice.
5.2 The Supplier may terminate only for a material breach that remains uncured for 90 days.

6. Confidentiality
6.1 Each party shall keep the other's confidential information secret for three years after the agreement ends.

7. Disputes
7.1 Disputes shall be decided by a sole arbitrator nominated by the Company. The seat is Mumbai.
` },
  { id: 'd-emp', matter_id: 'm-arvo', title: 'Senior engineer employment contract', kind: 'contract', body: `
EMPLOYMENT CONTRACT

This contract is made between Arvo Robotics Pvt. Ltd. ("the Employer") and the employee named in Annexure A ("the Employee").

1. Role
1.1 The Employee is appointed Senior Engineer and shall devote full working time to the Employer.
1.2 During employment the Employee shall not work for any other business without written permission.

2. Pay
2.1 The Employer shall pay the salary stated in Annexure A on the last working day of each month.

3. Notice
3.1 Either party may end this contract by giving 60 days' written notice.

4. Restraint
4.1 For 24 months after termination of employment for any reason, the Employee shall not join or advise any business that competes with the Employer anywhere in India.
4.2 For 12 months after leaving, the Employee shall not solicit the Employer's customers.

5. Confidentiality
5.1 The Employee shall keep all confidential information secret during and after employment.

6. Governing law
6.1 This contract is governed by Indian law and the courts at Pune have jurisdiction.
` },
  { id: 'd-memo', matter_id: 'm-cheque', title: 'Bank return memo and account note', kind: 'evidence', body: `
CHEQUE RETURN MEMO

Cheque no. 004418 for Rs. 18,40,000 drawn by Volga Garments Pvt. Ltd. in favour of Tarini Textiles LLP was returned unpaid.

Reason: funds insufficient. The memo was received by Tarini Textiles LLP on {{-22}}.

Account note prepared by Meera Nair: the cheque was given against invoices TT/311 and TT/318 for cotton fabric delivered in two lots. Volga Garments confirmed both deliveries by email. No part payment has been received since.
` },
  { id: 'd-award', matter_id: 'm-nila', title: 'Note on the award', kind: 'other', body: `
NOTE ON THE AWARD

The signed award was received on {{-79}}. It allows Kestrel EPC liquidated damages of Rs. 4.2 crore for a delay of 210 days.

The arbitrator recorded that Kestrel led no evidence of actual loss, but treated the contractual rate as conclusive.

Clause 21 of the contract provided for a sole arbitrator to be appointed by Kestrel's managing director. Nilgiri objected to the appointment by letter before the first sitting and did not waive the objection in writing.
` },
  { id: 'd-msgs', matter_id: 'm-flat', title: 'Messages with the promoter’s sales office', kind: 'evidence', body: `
Extract of WhatsApp messages exported from the client's phone.

{{-690}}, sales office: "Possession will be ready within the date, madam. Finishing work is going on."

{{-400}}, client: "It is now nine months late. Please confirm the date in writing."

{{-396}}, sales office: "Management is saying next Diwali. We cannot give in writing."

{{-60}}, sales office: "If you cancel now the earnest money will not be returned as per agreement."
` },
]
