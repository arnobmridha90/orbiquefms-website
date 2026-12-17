/* Orbique FMS cloud settings. The key below is the public "anon" key: it is safe in the browser,
   because every row is guarded by row-level security in the database. Never put a service key here. */
window.FMS_CONFIG = {
  url: 'https://sxrbrmdbaczhluwlbupn.supabase.co',
  /* run the server functions next to the database (Tokyo): about 4x faster than the nearest-to-visitor default */
  region: 'ap-northeast-1',
  /* the Android phone app (mobile/). This address sends people to the newest build (app/vercel.json) */
  apk: 'https://app.orbiquefms.com/s/orbique-fms.apk',
  key: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN4cmJybWRiYWN6aGx1d2xidXBuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE4MTk2OTMsImV4cCI6MjEwNzM5NTY5M30.kiDRaaX10zxWu_8eRgPfPr-CKRFsY9iqatjOF-H_5Lk'
};
