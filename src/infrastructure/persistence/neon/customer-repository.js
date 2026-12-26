/**
 * Neon / PostgreSQL customer repository adapter.
 * Satisfies the application customer-repository port.
 */
export function createNeonCustomerRepository(query) {
  return {
    async findByIdForUpdate(customerId) {
      const res = await query("SELECT * FROM customers WHERE id = $1 FOR UPDATE", [customerId]);
      return res.rows[0] || null;
    },

    async findById(customerId) {
      const res = await query("SELECT * FROM customers WHERE id = $1", [customerId]);
      return res.rows[0] || null;
    },

    async findByPhonesForUpdate(candidates) {
      const res = await query(
        "SELECT * FROM customers WHERE phone = ANY($1) ORDER BY id LIMIT 3 FOR UPDATE",
        [candidates]
      );
      return res.rows;
    },

    async findByPhones(candidates) {
      const res = await query(
        "SELECT * FROM customers WHERE phone=ANY($1) ORDER BY id LIMIT 2",
        [candidates]
      );
      return res.rows;
    },

    async insertCustomer({
      fullName,
      phone,
      email,
      dateOfBirth,
      tier,
      qrToken,
      pinHash,
      pinSalt,
      pinVersion,
    }) {
      const res = await query(
        "INSERT INTO customers (full_name,phone,email,date_of_birth,terms_accepted_at,points," +
        "total_spent_lyd,tier,qr_token,qr_status,qr_created_at,customer_pin_hash,customer_pin_salt,customer_pin_version) " +
        "VALUES ($1,$2,$3,$4,NOW(),0,0,$8,$5,'ACTIVE',NOW(),$6,$7,$9) " +
        "ON CONFLICT (phone) DO NOTHING RETURNING *",
        [fullName, phone, email, dateOfBirth, qrToken, pinHash, pinSalt, tier, pinVersion]
      );
      return res.rows[0] || null;
    },

    async updateBalanceAndTier({ customerId, points, totalSpentLyd, tier }) {
      if (totalSpentLyd === null || totalSpentLyd === undefined) {
        const res = await query(
          "UPDATE customers SET points = $1, tier = $2 WHERE id = $3 RETURNING *",
          [points, tier, customerId]
        );
        return res.rows[0] || null;
      }
      const res = await query(
        "UPDATE customers SET points = $1, total_spent_lyd = $2::numeric, tier = $3 " +
        "WHERE id = $4 RETURNING *",
        [points, totalSpentLyd, tier, customerId]
      );
      return res.rows[0] || null;
    },

    async addBonusPointsAndTier({ customerId, bonusPoints, tier }) {
      const res = await query(
        "UPDATE customers SET points=points+$1,tier=$3 WHERE id=$2 RETURNING *",
        [bonusPoints, customerId, tier]
      );
      return res.rows[0] || null;
    },

    async recordQrHistory({ customerId, qrToken, action, actorRole }) {
      await query(
        "INSERT INTO customer_qr_history (customer_id,qr_token,action,actor_role) " +
        "VALUES ($1,$2,$3,$4)",
        [customerId, qrToken, action, actorRole]
      );
    },

    async recordPinAudit({ customerId, action, actorRole }) {
      await query(
        "INSERT INTO customer_pin_audit(customer_id,action,actor_role) VALUES ($1,$2,$3)",
        [customerId, action, actorRole]
      );
    },

    async getShopDate(timeZone = "Africa/Tripoli") {
      const res = await query(
        "SELECT (NOW() AT TIME ZONE $1)::date::text AS shop_date",
        [timeZone]
      );
      return res.rows[0]?.shop_date || null;
    },

    async updatePin({ customerId, pinHash, pinSalt, pinVersion = "PBKDF2-SHA256-100000-v1" }) {
      const res = await query(
        "UPDATE customers SET customer_pin_hash=$1,customer_pin_salt=$2," +
        "customer_pin_version=$4 WHERE id=$3 RETURNING *",
        [pinHash, pinSalt, customerId, pinVersion]
      );
      return res.rows[0] || null;
    },

    async consumePinEnrollment({ tokenHash, customerId }) {
      const found = await query(
        "SELECT token_hash FROM customer_pin_enrollments WHERE token_hash=$1 AND customer_id=$2 " +
        "AND consumed_at IS NULL AND expires_at>NOW() FOR UPDATE",
        [tokenHash, customerId]
      );
      if (!found.rows.length) return false;
      await query("UPDATE customer_pin_enrollments SET consumed_at=NOW() WHERE token_hash=$1", [tokenHash]);
      return true;
    },

    async updateQrState({ customerId, qrToken, qrStatus, clearRevokedAt = true }) {
      const sqlText = clearRevokedAt
        ? "UPDATE customers SET qr_token=$1,qr_status=$2,qr_created_at=COALESCE(qr_created_at,NOW()),qr_revoked_at=NULL WHERE id=$3 RETURNING *"
        : "UPDATE customers SET qr_status=$1,qr_revoked_at=NOW() WHERE id=$2 RETURNING *";
      const params = clearRevokedAt ? [qrToken, qrStatus, customerId] : [qrStatus, customerId];
      const res = await query(sqlText, params);
      return res.rows[0] || null;
    },
  };
}
