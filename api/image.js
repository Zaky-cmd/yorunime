// Deprecated: YORUNIME kini memakai API Sanka Vollerei langsung dari
// frontend. Function proxy lama tidak dipakai lagi.
export default function handler(req, res) {
  res.status(410).json({ error: 'Endpoint ini sudah tidak dipakai.' });
}
