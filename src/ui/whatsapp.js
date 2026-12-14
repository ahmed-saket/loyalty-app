export function whatsappShareScriptBlock() {
  return `
    function formatWhatsAppPhone(rawPhone) {
      const ascii = String(rawPhone || "")
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
      let digits = ascii.replace(/[^0-9]/g, "");
      if (!digits) return null;
      if (digits.startsWith("00218") && digits.length >= 14) {
        digits = "218" + digits.slice(5);
      } else if (digits.startsWith("00")) {
        digits = digits.slice(2);
      } else if (/^0[29]\\d{8}$/.test(digits)) {
        digits = "218" + digits.slice(1);
      } else if (/^9\\d{8}$/.test(digits)) {
        digits = "218" + digits;
      }
      if (digits.startsWith("0") || digits.length < 8 || digits.length > 15) {
        return null;
      }
      return digits;
    }

    function buildWhatsAppLoyaltyMessage(customer, brandName) {
      return "مرحباً " + (customer.full_name || "") + "، رصيدك في " + (brandName || "") + " هو " + customer.points + " نقطة (المستوى: " + (customer.tier || "") + ").";
    }

    function shareCustomerViaWhatsApp(customer, brandName, onError) {
      if (!customer) {
        if (onError) onError("يرجى تحديد العميل أولاً.");
        return false;
      }
      const waPhone = formatWhatsAppPhone(customer.phone);
      if (!waPhone) {
        if (onError) onError("لا يمكن المشاركة عبر واتساب: رقم هاتف العميل غير صالح أو غير متوفر.");
        return false;
      }
      const text = buildWhatsAppLoyaltyMessage(customer, brandName);
      window.open("https://wa.me/" + waPhone + "?text=" + encodeURIComponent(text), "_blank", "noopener");
      return true;
    }
  `;
}

