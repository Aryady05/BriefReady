export const EXAMPLE_REQUEST = "Build a modern website quickly";

export const SHOPIFY_EXAMPLE_REQUEST = `Hi, I’m looking for an experienced Shopify freelancer to design and launch a clean, high-converting online store for our sustainable skincare brand by June 20.

**Scope & Features:**

- **Pages:** Home, Shop All, Individual Product Pages (8 SKUs initially), Our Story/Ingredients, Skincare Quiz, and Contact/FAQ.
- **Integrations:** Setup of Razorpay and Stripe payment gateways, Shiprocket for local shipping automation, WhatsApp chat widget, and a customer review app (like Judge.me).
- **Optimization:** Mobile-first responsive design, fast page load speeds, and basic on-page SEO setup.

**Assets & Setup:**

- I already have our domain purchased, brand logo, color palette, high-resolution product photos, and ingredient descriptions ready to share on Google Drive by May 25.
- I’m open to customizing a premium Shopify 2.0 theme (like Impulse or Prestige) rather than building from scratch so I can easily manage inventory and discounts myself.

**Design Style & Budget:**
We want a fresh, minimal, botanical-inspired look with earthy tones, similar to Minimalist and Juicy Chemistry. Our budget is around ₹50,000–₹70,000.

If you’re available to meet the June 20 launch date, please send over your portfolio of Shopify stores and your estimated quote.

Best regards,
**Ananya Demo**
Founder, Verdant Skin Co.
Email: ananya@example.com
Mobile: +1 (202) 555-0147`;

export const MOBILE_UI_EXAMPLE_REQUEST = `Hi, I’m looking for a freelance UI/UX designer to design the mobile app interface (iOS and Android) for our upcoming habit-tracking and mindfulness app, with all final screens due by May 10.

**Scope & Deliverables:**

- **Screen Count:** Approximately 18–22 core screens, including Onboarding, Sign-Up/Login, Daily Habit Dashboard, Mood Tracker, Guided Audio Player, Progress Analytics, and User Profile/Settings.
- **Design System:** A clean, scalable component library in Figma (buttons, cards, icons, typography scale, and both Light and Dark mode color tokens).
- **Prototype:** A clickable, interactive Figma prototype ready for user testing and developer handoff.

**Design Style & References:**

- We want a calm, intuitive, and distraction-free interface with soft rounded cards, gentle pastel accents, and clear visual progress indicators—similar in feel to Headspace and Notion.
- We already have our app name, logo, and rough wireframes/user flow mapped out in FigJam, which I can share immediately upon starting.

**Budget & Timeline:**
Our budget is between ₹65,000 and ₹85,000 ($800–$1,000), and we’d like to review initial wireframes/moodboards within the first week, followed by two rounds of feedback on the high-fidelity screens. Please share your Figma portfolio, relevant mobile app case studies, and your availability.`;

export const REQUEST_EXAMPLES = [
  { id: "vague", label: "Vague website", text: EXAMPLE_REQUEST },
  {
    id: "shopify",
    label: "Shopify skincare store",
    text: SHOPIFY_EXAMPLE_REQUEST,
  },
  {
    id: "mobile-ui",
    label: "Mobile app UI/UX",
    text: MOBILE_UI_EXAMPLE_REQUEST,
  },
] as const;
