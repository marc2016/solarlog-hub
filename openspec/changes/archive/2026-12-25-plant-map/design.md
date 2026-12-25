# Design

## Decisions

- **Images of the surveying offices, not Esri World Imagery.** They are open data with 10 cm (North Rhine-Westphalia) or 20 cm per pixel and need no account. For Esri, use without an account is not clearly permitted, and the nationwide service of the BKG costs money.
- **OpenStreetMap lies below the images.** It gives orientation when zoomed out, and is what remains where no image service is known: outside Germany, in Bremen and Schleswig-Holstein, or when a service fails.
- **The federal state comes from Nominatim** as an ISO 3166-2 code. Rectangles around the states overlap, and exact borders would be a large file. A search hit already carries the code, so only a click needs another request.
- **The hub talks to Nominatim, not the browser.** Its usage policy asks for an identifiable client and at most one request per second, which only a common queue can keep. It also forbids search while typing, so the search runs on Enter or with the button.
- **The browser loads the images itself.** Passing them through the hub would only add load. The services therefore see the address of the browser and the shown area; the form and the README say so.
- **`PUT /api/installations/:id/location` changes only the location.** The page would otherwise have to send back all plant facts, and could overwrite newer ones.
- **Changing the location is a mode of its own**, so that a stray click on the map does nothing. Without a location the page starts in this mode.
- **The mouse wheel zooms only after a click into the map**, so that scrolling the page does not get stuck in it.
- **Leaflet is loaded with the map**, not with the first page.
