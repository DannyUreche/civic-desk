-- The three MVP request types. Admins can add more through the API without a deployment.

INSERT INTO request_type (code, name_ro, name_en, description_ro, description_en, department, sla_days,
                          fee_amount, process_key, form_schema, required_documents)
VALUES
(
  'TAX_CERTIFICATE',
  'Certificat de atestare fiscală',
  'Tax certificate',
  'Atestă că nu aveți datorii la bugetul local. Necesar la notar, bancă sau în licitații.',
  'Certifies that you have no debts to the local budget. Needed for notaries, banks or tenders.',
  'TAX', 2, 0.00, 'taxCertificate',
  $json$
  {
    "fields": [
      { "name": "cnp", "type": "TEXT", "required": true, "pattern": "^[1-9][0-9]{12}$",
        "label": { "ro": "CNP", "en": "Personal numeric code (CNP)" },
        "help":  { "ro": "13 cifre, ca în cartea de identitate.", "en": "13 digits, as on your ID card." } },
      { "name": "address", "type": "TEXT", "required": true, "maxLength": 200,
        "label": { "ro": "Adresa de domiciliu", "en": "Home address" } },
      { "name": "purpose", "type": "SELECT", "required": true,
        "label": { "ro": "Scopul certificatului", "en": "Purpose of the certificate" },
        "options": [
          { "value": "NOTARY", "label": { "ro": "Notar (vânzare, succesiune)", "en": "Notary (sale, inheritance)" } },
          { "value": "BANK",   "label": { "ro": "Bancă", "en": "Bank" } },
          { "value": "TENDER", "label": { "ro": "Licitație publică", "en": "Public tender" } },
          { "value": "OTHER",  "label": { "ro": "Altul", "en": "Other" } }
        ] },
      { "name": "purposeDetails", "type": "TEXTAREA", "required": false, "maxLength": 500,
        "label": { "ro": "Detalii (opțional)", "en": "Details (optional)" } }
    ]
  }
  $json$::jsonb,
  $json$
  [
    { "code": "ID_CARD", "required": true, "maxSizeMb": 10,
      "acceptedTypes": ["application/pdf", "image/jpeg", "image/png"],
      "label": { "ro": "Act de identitate", "en": "Identity document" } }
  ]
  $json$::jsonb
),
(
  'URBANISM_CERTIFICATE',
  'Certificat de urbanism',
  'Urban planning certificate',
  'Informează asupra regimului juridic, economic și tehnic al unui teren sau al unei clădiri.',
  'States the legal, economic and technical status of a plot of land or a building.',
  'URBANISM', 30, 50.00, 'urbanismCertificate',
  $json$
  {
    "fields": [
      { "name": "propertyAddress", "type": "TEXT", "required": true, "maxLength": 200,
        "label": { "ro": "Adresa imobilului", "en": "Property address" } },
      { "name": "cadastralNumber", "type": "TEXT", "required": true, "pattern": "^[0-9]{1,10}$",
        "label": { "ro": "Număr cadastral", "en": "Cadastral number" } },
      { "name": "landBookNumber", "type": "TEXT", "required": true, "pattern": "^[0-9]{1,10}$",
        "label": { "ro": "Număr carte funciară", "en": "Land book number" } },
      { "name": "surfaceSqm", "type": "NUMBER", "required": true, "min": 1, "max": 1000000,
        "label": { "ro": "Suprafața terenului (m²)", "en": "Land surface (m²)" } },
      { "name": "purpose", "type": "SELECT", "required": true,
        "label": { "ro": "Scopul solicitării", "en": "Purpose of the request" },
        "options": [
          { "value": "BUILD",    "label": { "ro": "Construire", "en": "Construction" } },
          { "value": "DEMOLISH", "label": { "ro": "Desființare", "en": "Demolition" } },
          { "value": "SALE",     "label": { "ro": "Vânzare / dezmembrare", "en": "Sale / division" } },
          { "value": "INFO",     "label": { "ro": "Informare", "en": "Information" } }
        ] },
      { "name": "description", "type": "TEXTAREA", "required": true, "minLength": 20, "maxLength": 2000,
        "label": { "ro": "Descrierea lucrărilor", "en": "Description of the works" } }
    ]
  }
  $json$::jsonb,
  $json$
  [
    { "code": "ID_CARD", "required": true, "maxSizeMb": 10,
      "acceptedTypes": ["application/pdf", "image/jpeg", "image/png"],
      "label": { "ro": "Act de identitate", "en": "Identity document" } },
    { "code": "PROPERTY_DEED", "required": true, "maxSizeMb": 10,
      "acceptedTypes": ["application/pdf"],
      "label": { "ro": "Act de proprietate", "en": "Property deed" } },
    { "code": "LAND_BOOK_EXTRACT", "required": true, "maxSizeMb": 10,
      "acceptedTypes": ["application/pdf"],
      "label": { "ro": "Extras de carte funciară (max. 30 zile)", "en": "Land book extract (max. 30 days old)" } },
    { "code": "SITE_PLAN", "required": true, "maxSizeMb": 10,
      "acceptedTypes": ["application/pdf", "image/jpeg", "image/png"],
      "label": { "ro": "Plan de încadrare în zonă", "en": "Site location plan" } }
  ]
  $json$::jsonb
),
(
  'PUBLIC_ISSUE_REPORT',
  'Sesizare',
  'Public issue report',
  'Semnalați o problemă în oraș: gropi, iluminat, gunoi, spații verzi.',
  'Report a problem in the city: potholes, street lights, garbage, green spaces.',
  'PUBLIC_WORKS', 30, 0.00, 'publicIssueReport',
  $json$
  {
    "fields": [
      { "name": "category", "type": "SELECT", "required": true,
        "label": { "ro": "Categorie", "en": "Category" },
        "options": [
          { "value": "POTHOLE",  "label": { "ro": "Groapă în carosabil", "en": "Pothole" } },
          { "value": "LIGHTING", "label": { "ro": "Iluminat public", "en": "Street lighting" } },
          { "value": "GARBAGE",  "label": { "ro": "Gunoi / salubrizare", "en": "Garbage / sanitation" } },
          { "value": "GREEN",    "label": { "ro": "Spații verzi", "en": "Green spaces" } },
          { "value": "OTHER",    "label": { "ro": "Altele", "en": "Other" } }
        ] },
      { "name": "location", "type": "LOCATION", "required": true,
        "label": { "ro": "Locația problemei", "en": "Location of the issue" },
        "help":  { "ro": "Alegeți punctul pe hartă sau introduceți coordonatele.", "en": "Pick the point on the map or enter the coordinates." } },
      { "name": "address", "type": "TEXT", "required": false, "maxLength": 200,
        "label": { "ro": "Adresă sau reper (opțional)", "en": "Address or landmark (optional)" } },
      { "name": "description", "type": "TEXTAREA", "required": true, "minLength": 20, "maxLength": 2000,
        "label": { "ro": "Descrierea problemei", "en": "Description of the issue" } }
    ]
  }
  $json$::jsonb,
  $json$
  [
    { "code": "PHOTO", "required": true, "maxSizeMb": 10,
      "acceptedTypes": ["image/jpeg", "image/png"],
      "label": { "ro": "Fotografie", "en": "Photo" } }
  ]
  $json$::jsonb
);
