# Intégration Facturily ↔ site vitrine (contrat générique)

Objectif : qu'un garage qui utilise Facturily puisse **synchroniser son site** (n'importe lequel,
pas seulement SKH) avec son livre de police : quand un véhicule passe *réservé*, *vendu*, revient
*en stock*… dans Facturily, le site se met à jour tout seul. Sécurisé par une **clé API** et des
**webhooks signés**, comme Stripe ou GitHub.

Deux briques, toutes deux par entreprise :

| Brique                | Sens               | Sert à                                                        |
| --------------------- | ------------------ | ------------------------------------------------------------- |
| **Webhooks signés**   | Facturily → site   | prévenir le site à chaque changement (temps réel)             |
| **API REST + clé API**| site → Facturily   | relire l'état, rattraper un webhook perdu, importer le stock |

---

## 1. Côté Facturily (à construire, générique)

### 1.1 Clés API — Paramètres › Intégrations › Clés API

- Format `fk_live_` + 32 octets aléatoires en base64url (`generateSecureToken`). Affichée **une seule
  fois** ; seule l'empreinte SHA-256 est stockée (`hashSecureToken`), plus les 12 premiers caractères
  pour la reconnaître dans la liste.
- Liée à **une entreprise** ; créée et révoquée par un owner/admin ; `lastUsedAt`, expiration facultative.
- Portées : `vehicles:read` (V1). Plus tard : `vehicles:write`, `invoices:read`…
- Envoi : `Authorization: Bearer fk_live_…`. Limitation de débit (throttler déjà présent pour `/mcp`).

### 1.2 API publique `/api/v1` (lecture)

```
GET /api/v1/vehicles?status=in_stock,reserved&updated_since=2026-12-01T00:00:00Z&limit=50&cursor=…
GET /api/v1/vehicles/:id
GET /api/v1/vehicles/:id/poster?audience=france|export&format=feed|square|story&design=…   → PNG
```

L'objet `Vehicle` est une **projection publique** du `VehicleRegisterEntry` : jamais l'identité du
vendeur, le prix d'achat, la marge, ni les documents.

```jsonc
{
  "id": "uuid",
  "entryNumber": 128,
  "status": "in_stock",            // in_stock | reserved | sold | returned | voided (vehicleStatusOf)
  "statusChangedAt": "2026-12-20T10:12:00Z",
  "updatedAt": "2026-12-20T10:12:00Z",
  "vin": "WVWZZZAWZRU000000",
  "registration": "GY-389-DR",
  "make": "Volkswagen", "model": "Polo", "version": "1.0 TSI Life",
  "firstRegistrationDate": "2024-09-12",
  "mileage": 62605, "color": "Noir",
  "energy": "petrol", "transmission": "automatic",
  "price": 14390,                  // TTC (listing.price), null si non saisi
  "exportPrice": 11990,            // HT export (listing.exportPrice), null si non saisi
  "exportCountries": ["DZ"],
  "warrantyMonths": 12,
  "photos": [{ "url": "https://… (URL signée courte durée)", "width": 1600, "height": 1200 }]
}
```

`/poster` réutilise tel quel `vehiclePosterOf` + `vehiclePosterTemplate` : un site sans moteur de
rendu peut afficher l'affiche Facturily.

### 1.3 Webhooks — Paramètres › Intégrations › Webhooks

- Un point d'arrivée = URL **https**, événements cochés, secret `whsec_…` (affiché une fois, stocké
  **chiffré** — il faut le relire pour signer), actif/inactif, bouton « Envoyer un test ».
- Événements V1 : `vehicle.created`, `vehicle.updated`, `vehicle.status_changed`, `ping`.
- Requête : `POST`, corps JSON, timeout 10 s, succès = réponse 2xx.

```
Content-Type: application/json
Facturily-Event-Id: evt_…
Facturily-Event-Type: vehicle.status_changed
Facturily-Signature: t=1766225520,v1=<hex HMAC-SHA256(secret, `${t}.${corps brut}`)>
```

```jsonc
{
  "id": "evt_…",
  "type": "vehicle.status_changed",
  "createdAt": "2026-12-20T10:12:00Z",
  "companyId": "uuid",
  "data": { "vehicle": { /* Vehicle ci-dessus */ }, "previousStatus": "in_stock" }
}
```

- Nouvelles tentatives : 1 min, 5 min, 30 min, 2 h, 6 h, 24 h, puis « échec » ; journal des envois
  (code, durée, extrait de réponse) et bouton « Renvoyer ».
- **Attention : le statut est dérivé** (`vehicleStatusOf`) : *réservé* = une facture brouillon/impayée
  porte le VIN, *vendu* = elle est payée, *rendu* = dépôt-vente rendu, *annulé* = entrée annulée. Le
  changement de statut vient donc souvent d'une **facture**, pas du véhicule. Il faut, après toute
  écriture qui touche une entrée du registre **ou une facture portant un VIN** (création, paiement,
  annulation, avoir, retour de dépôt, annulation d'entrée), recalculer le statut, le comparer au
  dernier statut publié (colonne sur l'entrée) et mettre l'événement dans une *outbox* envoyée par un
  worker. Une réconciliation nocturne rattrape les oublis.
- L'ordre n'est pas garanti : chaque événement porte `updatedAt` ; le récepteur ignore ce qui est plus
  ancien que ce qu'il a déjà appliqué.

---

## 2. Côté site (récepteur de référence — ce dépôt)

- `POST /api/integrations/facturily/webhook` ([route](../src/app/api/integrations/facturily/webhook/route.ts),
  logique dans [src/lib/server/facturily.ts](../src/lib/server/facturily.ts)).
- Vérifie la signature (HMAC, comparaison à temps constant, horodatage à ±5 min), ignore un événement
  déjà traité (`facturily_events`, idempotence), puis applique.
- Rattachement d'un véhicule Facturily à une annonce : `cars.facturily_vehicle_id`, sinon VIN (du
  rapport d'expertise importé), sinon immatriculation (sans espaces ni tirets) — puis le lien est
  enregistré.
- Correspondance des statuts :

  | Facturily  | Site                                                     |
  | ---------- | -------------------------------------------------------- |
  | `in_stock` | `disponible` (une annonce `en_arrivage` le reste)        |
  | `reserved` | `reserve`                                                |
  | `sold`     | `vendu`                                                  |
  | `returned` · `voided` | inchangé, noté « à traiter » dans le journal (le site n'a pas d'état « retiré ») |

- Variables d'environnement (Railway) : `FACTURILY_WEBHOOK_SECRET` (le `whsec_…`), et pour la
  relecture par l'API : `FACTURILY_API_KEY` (le `fk_live_…`), `FACTURILY_API_URL`
  (`https://api.facturily.com/api/v1`). Jamais dans le code ni la base.
- Migration : `supabase/migrations/20261220120000_facturily_sync.sql`.
