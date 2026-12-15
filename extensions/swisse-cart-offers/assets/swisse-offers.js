if (!customElements.get("swisse-cart-offers")) {
  class SwisseCartOffers extends HTMLElement {
    connectedCallback() {
      if (this.events) return;

      this.events = new AbortController();
      this.root = this.dataset.root.replace(/\/?$/, "/");
      this.buttons = [...this.querySelectorAll("[data-variant]")];
      this.addonIds = new Set(this.buttons.map((btn) => btn.dataset.variant));
      this.status = this.querySelector("[data-status]");
      this.upsells = this.querySelector("[data-upsells]");

      const options = { signal: this.events.signal };

      this.addEventListener("click", (event) => {
        const button = event.target.closest("button[data-variant]");
        if (button) this.sync(button.dataset.variant);
      }, options);

      document.addEventListener("swisse:cart-updated", () => this.sync(), options);
      window.addEventListener("pageshow", () => this.sync(), options);

      this.sync();
    }

    disconnectedCallback() {
      this.events?.abort();
      this.events = null;
    }

    async cartRequest(path, body) {
      const response = await fetch(`${this.root}${path}`, {
        method: body ? "POST" : "GET",
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.description || "Could not update your cart.");
      }
      return result;
    }

    offerKind(item) {
      const id = String(item.variant_id);
      const marker = item.properties?._swisse_offer;

      if (marker === "gift" && id === this.dataset.gift) return "gift";
      if (marker === "addon" && this.addonIds.has(id)) return "addon";
      return null;
    }

    addVariant(id, kind) {
      return this.cartRequest("cart/add.js", {
        items: [{
          id,
          quantity: 1,
          properties: { _swisse_offer: kind },
        }],
      });
    }

    async sync(selectedId) {
      if (this.busy) return;
      this.busy = true;

      try {
        const cart = await this.cartRequest("cart.js");
        if (!this.isConnected) return;

        // Shopify Ajax Cart amounts are in paise for INR.
        const subtotal = cart.items.reduce((sum, item) => {
          return this.offerKind(item) ? sum : sum + item.original_line_price;
        }, 0);

        const giftEligible = cart.currency === "INR" && subtotal > 160000;
        const addonEligible = cart.currency === "INR" && subtotal > 234900;

        let hasGift = false;
        const added = new Set();
        const updates = {};

        for (const item of cart.items) {
          const kind = this.offerKind(item);
          if (!kind) continue;

          const id = String(item.variant_id);
          let keep;

          if (kind === "gift") {
            keep = giftEligible && !hasGift;
            if (keep) hasGift = true;
          } else {
            keep = addonEligible && !added.has(id);
            if (keep) added.add(id);
          }

          const allowedQuantity = keep ? 1 : 0;
          if (item.quantity !== allowedQuantity) {
            updates[item.key] = allowedQuantity;
          }
        }

        this.upsells.hidden = !addonEligible;
        this.status.textContent = hasGift
          ? "Your free Swisse Eye Health+ gift is in your cart."
          : "";

        for (const button of this.buttons) {
          const inCart = added.has(button.dataset.variant);
          button.disabled = inCart;
          button.textContent = inCart ? "Added" : `Add for ₹${button.dataset.price}`;
        }

        if (Object.keys(updates).length) {
          await this.cartRequest("cart/update.js", { updates });
          window.location.reload();
          return;
        }

        if (giftEligible && !hasGift) {
          try {
            await this.addVariant(this.dataset.gift, "gift");
            window.location.reload();
            return;
          } catch (error) {
            this.status.textContent = `Free gift could not be added. ${error.message}`;
          }
        }

        if (selectedId && addonEligible &&
            this.addonIds.has(selectedId) && !added.has(selectedId)) {
          await this.addVariant(selectedId, "addon");
          window.location.reload();
        }
      } catch (error) {
        this.status.textContent = error.message || "Please refresh your cart.";
      } finally {
        this.busy = false;
      }
    }
  }

  customElements.define("swisse-cart-offers", SwisseCartOffers);
}