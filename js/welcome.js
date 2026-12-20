// Tidelight: First run and testers: What's new, the tour and the welcome.
import { openAccuracy } from './accuracy.js?v=8.25';
import { APP_VERSION } from './version.js?v=8.25';
import { esc, toast, getPosition, uid } from './util.js?v=8.25';
const openSkyAR = (...a) => import('./skyar.js?v=8.25').then(m => m.openSkyAR(...a));   // loaded when first opened (8.12)
import { isConfigured, currentUser, createAccount, signInWithPassword, syncNow, joinCrew } from './sync.js?v=8.25';
import { HUNT_ORDER, HUNT_LABEL } from './hunts.js?v=8.25';
import { searchPlaces, placeName } from './api.js?v=8.25';
import { update } from './storage.js?v=8.25';
import { $, $$, S, closeSheet, forecasts, openSheet, ui } from './core.js?v=8.25';
import { render, setTab } from './app.js?v=8.25';
import { openAligner, openTideWindows } from './planners.js?v=8.25';
import { G, avatar, day3am, demoSkyDay, lightBand, toneDot } from './forecast.js?v=8.25';
import { loadBandArt, drawBand } from './band.js?v=8.25';
import { PIN_ICON } from './here.js?v=8.25';
import { loadCrew } from './crews.js?v=8.25';

/* ================= first-run welcome ================= */
/* ================= what's new ================= */
// For testers: what changed in each update. Opens once after an update, and any time from You.
export const SEEN_VERSION = 'tidelight:seenVersion';
export const WHATS_NEW = [
  { v: '8.25', date: '20 Dec', title: 'Chase mode in glass', items: ['Chase mode\'s panel and cards now use the same liquid glass as the rest of the app. The lightning warning keeps its red glow so it still stands out.'] },
  { v: '8.24', date: '20 Dec', title: 'Chase mode', items: ['Storms has a new Chase mode for when you\'re out. It shows the live radar with you on the map, tracks the heavy cells, refreshes every 5 minutes and keeps your screen on.', 'Tap a cell to plan an intercept. Tidelight works out where to stand in front of it, when to be there, which way to face and how the sun will light it, with a Directions button.', 'A lightning warning shows when a heavy cell is within about 12 km or coming at you. Shelter in a hard-topped car, and wait 30 minutes after the last thunder.', 'Storm light: chase mode spots rainbow chances, low sun on a storm, and mammatus as a storm moves off near sunset. Storm areas now say when showers before sunset could bring rainbows.', 'BOM thunderstorm warnings show at the top of Storms and in chase mode, and severe ones can send an alert. Always check BOM too: Tidelight isn\'t a warning service.'] },
  { v: '8.23', date: '19 Dec', title: 'Dream conditions', items: ['Every spot can now have dream conditions: your own recipe for a special shot there. Open a spot and tap Add a dream.', 'Pick when (sunrise, daytime, sunset or after dark) and add conditions. There are lots to choose from: cloud at each level, fog, humidity, haze, rain, storms, wind, snow, waves, swell direction and period, tide, the moon, the Milky Way, aurora, the sun or moon on a line, and months of the year.', 'Mark each condition as a must or a nice-to-have. A dream can have two or three parts, like golden sea mist at sunset and then the Milky Way the same night.', 'When every must lines up, it shows at the top of the Forecast and ranks above the colour score. Far out, or with the weather models disagreeing, it shows as a possible dream until it firms up. One must short shows as a near miss.', 'Alerts tell you when a dream lines up and the models agree, up to 4 days ahead, and again if it falls through. Turn them on or off under You, Alerts.'] },
  { v: '8.22', date: '19 Dec', title: 'Storms on the radar, and a forecast that learns', items: ['Storms, Today: Tidelight reads the live radar around you. It finds the heavy cells, works out which way each is moving, and tells you if one will pass near you and when.', 'Storm areas now show the cloud base, the chance of hail and the gusts. Low bases mean shelf clouds and lowered structure. Hail means protect the car and gear.', 'Storm scores show how they have moved since earlier, like "Up from 35 earlier today". Rising scores mean the models are warming to it.', 'Sunrise and sunset briefings show how the forecast has moved over the last three days. A steady forecast is easier to trust than one that keeps changing.', 'Tidelight now learns the forecast\'s habits at your spots from your logged shoots, like calling too much low cloud. Once it has eight shoots, the briefing shows the score with those habits corrected. Each shoot now also keeps every model\'s forecast, so it can learn which model is closest for you. See You, How accurate is Tidelight?'] },
  { v: '8.21', date: '19 Dec', title: 'Chances, a live satellite check, and sharing ratings', items: ['Sunrise and sunset briefings now show the chance of good colour. The European weather model is run 51 times with small changes, and each run is scored. You see how many come out good and the likely range, not just one number.', 'In the last three hours before a sunrise or sunset, the briefing checks the latest satellite image. It looks along the line towards the sun, near and far, and says whether it\'s clearer or cloudier than forecast. The picture is there too, so you can judge it yourself.', 'New in You, Score tuning: you can choose to share your rated shoots to help tune the score for everyone. Only the weather, the score and your rating are shared, with no spot names, places or photos. Turn it off and what you shared is removed.'] },
  { v: '8.20', date: '16 Dec', title: 'Find a place on the light map', items: ['The light map has a search button at the top. Your spots are listed first, nearest first. Type to search any place, like a beach, lookout or town, and tap one to move the pin there.'] },
  { v: '8.19', date: '16 Dec', title: 'The light map', items: ['The light dial is now the light map. Open it from a session\'s briefing, or from Tools. It shows the spot on a satellite map, with rays for sunrise, sunset, moonrise and moonset, and for the sun and moon at the time you pick.', 'The ring around the pin is the sky seen from above. The sun\'s track runs across it, closer to the pin the higher it climbs, coloured by the light. The moon\'s track is dashed.', 'Drag along the timeline to move through the day. Tap a time at the top, like Sunset or Blue hour, to jump straight there. It also tells you how long shadows are.', 'Drag the pin to try another standpoint. Tap Line it up, then a lighthouse or peak, to see how far off the sun is, and Find dates for when the sun or moon rises or sets behind it.'] },
  { v: '8.18', date: '16 Dec', title: 'Ready for travel', items: ['Spots a long way from home, like overseas, no longer get a leave time from your home. They show when to be there instead. Alerts say the same.', 'The cloud map names places around Bali, and the compass in Sky view and Field mode allows for the magnetic difference there.'] },
  { v: '8.17', date: '15 Dec', title: 'Look back at past shoots', items: ['New Past shoots, in Plans under History. It lists every shoot you\'ve been to, with low, mid and high cloud at the time, Tidelight\'s score and your rating. Filter by spot, by sunrise or sunset, or just the ones you rated 7 or more.', 'Tap a shoot for the full sky that day: cloud, rain, wind and direction, visibility, humidity and the moon. At coastal spots it shows the tide height, whether it was rising or falling, and the waves too.', 'Compare with an upcoming session puts that shoot next to a coming one, row by row, tide included, and says how alike the two are.', 'Session briefings now list your rated shoots that had a similar sky, so you can see how they turned out.'] },
  { v: '8.16', date: '14 Dec', title: 'Fog on its own in the cloud map', items: ['In the cloud map you can now show fog by itself. Turn off Low, Mid and High and leave Fog on.', 'Turning Fog off brings the cloud layers back, so the map is never empty.'] },
  { v: '8.15', date: '14 Dec', title: 'Steadier Sky view, planets and a moon calendar', items: ['Sky view holds still when you hold still. Small wobbles from the compass are now ignored, and real turns are still followed quickly.', 'Planets are in Sky view: Mercury, Venus, Mars, Jupiter and Saturn, with how bright each one is. Turn them off under Layers.', 'Tap the date in Sky view for a calendar of the month. Each night shows its moon, and dark nights for the Milky Way are marked. There\'s a shortcut to the next new moon.', 'Plans now keep the wind direction. Your plan shows the wind forecast now, and what it was when you planned it if it has changed.', 'Shot something you didn\'t plan? There\'s now a button for it at the top of Plans. Pick the session and rate the light straight away.'] },
  { v: '8.14', date: '13 Dec', title: 'Fewer false storm alarms', items: ['Storm scores now need the weather models to actually build showers or thunder nearby. Storm energy on its own no longer counts for much.', 'A hot, clear day with nothing building used to score around 40. Now it reads "No storms expected". Real storm days score the same as before.', 'When there\'s energy but nothing building, the storm card says so.'] },
  { v: '8.13', date: '11 Dec', title: 'Fog alerts, and roomier Spots', items: ['New fog alerts. At 7pm you get a heads-up when tomorrow\'s sunrise looks foggy at a spot with Fog on. If it looks less likely later that evening, you hear that too.', 'Set the fog score you want in You, Alerts. Lower catches more misty mornings. Higher means only thick fog.', 'On Spots, the day squares now run the full width of each card, so they\'re bigger and easier to tap. The spot\'s photo sits behind them.'] },
  { v: '8.12', date: '11 Dec', title: 'Quicker to open', items: ['The app opens faster. Sky view, the cloud map and the welcome screens now load the first time you open them, not every time the app starts.', 'Old code and styles that nothing used any more are gone, so there\'s less to download.'] },
  { v: '8.11', date: '11 Dec', title: 'Lighter on your battery', items: ['The light band uses far less battery. It draws the still sky once, then only moves the clouds, stars and rain, and it rests when you scroll it off screen.', 'Pictures are kept between updates, so they\'re not downloaded again each time. They\'re saved ahead too, so every screen has its pictures with no reception.', 'The scene photos are lighter to download, with no difference you\'ll see.', 'Fixed an error when closing the cloud map while it was still loading.'] },
  { v: '8.10', date: '11 Dec', title: 'Rating a shoot, redone', items: ['Rating a shoot has the new look: the spot\'s photo, the day\'s sunrise, sunset, cloud and wind, and a big amber score.', 'More reasons to pick from. What made it good now includes afterglow, sun rays, blue hour, reflections, lightning, big waves, waterfall flow, stars and aurora.', 'Downsides now include flat and grey, the sun never breaking through, the colour fading fast, haze or smoke, fog hiding the view, a calm sea and a bright moon.', 'Reasons that aren\'t about the light, like a closed track or leaving early, still don\'t count against the score.'] },
  { v: '8.9', date: '11 Dec', title: 'Pictures that fit the place', items: ['Spots without their own photo now show a scene of what they\'re for: a waterfall, rainforest, fog, storm, aurora, the Milky Way and more.', 'Coastal spots get a coast scene, so two places no longer share the same generic sky.', 'In lists and on Spots, those spots show their hunt as a 3D icon, to match the weather icons.', 'Your own photos still come first wherever you\'ve added one.'] },
  { v: '8.8', date: '11 Dec', title: 'Fog, and the celestial pole', items: ['The cloud map has a Fog layer. Fog shows as a soft pale veil on the ground, so a foggy valley or summit no longer just reads as low cloud.', 'Tap a foggy place and the card says so, with how thick the fog is.', 'Sky view marks the celestial pole, the point the stars turn around, for lining up star trails. It shows how high it sits and which way the stars turn.', 'When the pole is off screen, an amber arrow at the edge shows which way to turn. You can switch it off under Layers.'] },
  { v: '8.7', date: '11 Dec', title: 'A new share card', items: ['Share cards have a new design: your photo and the score in a glowing glass card over a stormy sky.', 'They now show more. The golden hour and blue hour times, which way the light comes from, the tide or the weather, and when to be there.', 'The cloud layer that matters most is picked out in amber on the photo.'] },
  { v: '8.6.4', date: '9 Dec', title: 'A new icon', items: ['Tidelight has a new icon: a glowing sun rising through dark cloud, to match the new look.', 'If your home screen still shows the old one, remove Tidelight from your home screen and add it again from Safari\'s Share menu.'] },
  { v: '8.6.3', date: '9 Dec', title: 'Sky view, redone', items: ['Sky view now has its own button on Forecast, next to Cloud map. It opens for the session you\'ve chosen, or right where you are.', 'Reading the band, under the light band, now shows the new skies, clouds, rain and glass circles, so you can see what each one means.', 'Sky view has the new look: glowing glass controls and names on the sky in the app\'s serif.', 'It also shows far more night sky targets. There are nebulae like the Trifid, Eagle and Orion, clusters like Omega Centauri, 47 Tucanae and the Pleiades, bright stars, and the south celestial pole for star trails.', 'The Milky Way photo is softer by default. You can still change its strength under Layers.'] },
  { v: '8.6.2', date: '9 Dec', title: 'Light path, one tap away', items: ['The cloud map has a Light path button. It shows the side view of the sun, the cloud and you, starting from home.', 'Tap anywhere on the map to see the light path from there instead.'] },
  { v: '8.6.1', date: '9 Dec', title: 'Tidier hourly list', items: ['In Right now\'s hourly list, the rain amount now sits under the rain chance. It no longer runs into the wind.'] },
  { v: '8.6', date: '9 Dec', title: 'Spots, redone', items: ['Each spot is now a glass card with its own photo, its name and its next seven days.', 'Go days glow bright amber and maybe days are a deeper bronze. A dashed red edge still means the weather models disagree.', 'Today is underlined in amber in the row of days above the cards.', 'On Forecast, the Key under the week now shows the new 3D weather icons, and what the amber squares mean.'] },
  { v: '8.5', date: '9 Dec', title: 'A new briefing, Right now and share cards', items: ['The briefing has the new look. The spot\'s photo is bigger, and the score sits beside the name.', 'The plan is a glass card with a line of dots. The best moment glows amber so it\'s easy to find.', 'Compass, Sky view and Light dial are now three big buttons under On location.', 'Every sheet now has the glowing glass edge and the stormy sky behind it.', 'Right now opens with a big read of the conditions where you are, with 3D weather icons through the hourly forecast.', 'The welcome tour shows the real light band and cloud map.', 'Share cards have a new look to match: your photo in glowing glass, over the stormy sky.'] },
  { v: '8.4', date: '9 Dec', title: 'A stormier sky, and rain on the band', items: ['The Daylight theme is gone. The new look is built for the dark, so Tidelight is now always dark.', 'If you had Daylight or Match my phone set, you\'ll see the dark theme. The Festive theme is still under You, Display.', 'A new stormy night sky with an amber glow sits behind every page.', 'The light band\'s rain falls again, and the sun and moon are back on it. Its clouds now float gently up and down.'] },
  { v: '8.3', date: '9 Dec', title: 'More weather icons, clearer map names', items: ['Nine new weather icons, so the icon matches the sky more closely.', 'Nights now show the moon behind light or heavy cloud, and rain after dark has its own icon.', 'Days tell apart a little cloud, mostly cloudy, thin high cloud and full overcast.', 'Fog, drizzle and wind of 35 km/h or more each have their own icon too.', 'On the cloud map, town names and your spots now sit on top of the cloud. You can always see where you\'re looking, even under heavy cloud.'] },
  { v: '8.2', date: '9 Dec', title: 'Glowing glass and Big seas', items: ['Glass edges now catch an amber glow at the corners, like low sun on glass. Buttons and the tab bar too.', 'A smoky night sky now sits behind every page.', 'Big seas has a cleaner layout. Each spot\'s week of swell sits in a glass card, with the top-6 line in amber.', 'When there are no big seas, the biggest day\'s percentage is picked out in amber.'] },
  { v: '8.1', date: '9 Dec', title: 'Storms, redone', items: ['The Storms page has a new map. Victoria is drawn in dark relief with a glowing edge, and storm cells show as soft lights.', 'Brighter, bigger cells mean stronger storms. Dotted arrows show which way they drift.', 'The day buttons and area cards are easier to read, with each area\'s score large on the left.', 'Cards across the app have a glass finish again, with a light edge that warms to amber at the bottom.'] },
  { v: '8.0.1', date: '9 Dec', title: 'Cloud map fix and a cleaner top', items: ['The big sky picture at the top of Forecast is gone. It showed the same picture for every place.', 'The temperature, wind, high and low, sunrise and sunset now sit in the spot card, with that spot\'s own photo above.', 'The cloud map\'s base map shows properly again. The "API key required" marks are gone.', 'Land and sea now sit in a dark navy, so the clouds and rain stand out.'] },
  { v: '8.0', date: '9 Dec', title: 'A new look', items: [
    'Tidelight has a new look. Real painted skies, glass cards and an amber glow for the best light.',
    'The top of the Forecast now shows the conditions where you\'re looking: the temperature, the sky, the day\'s high and low, and sunrise and sunset.',
    'The light band is now drawn from real sky colours, from starry night through dawn, golden hour and sunset. Forecast cloud hovers where it\'s due, rain falls in the wet hours and the moon shows at night.',
    'Weather icons are now 3D, and a new Next hours row shows the temperature and sky hour by hour. Golden and blue hours glow amber.',
    'The best session\'s card now shows the spot\'s own photo, with how much high, mid and low cloud is about.',
    'The cloud map shows cloud as it looks from above, over a dark map. Thin cloud breaks into patches and thick cloud shows whole. Rain now shows too, light to heavy.',
    'The side view in the cloud map now shows the curve of the earth at dusk, a photographer on the rock, and the cloud decks lit by the setting sun.',
  ] },
  { v: '7.10', date: '9 Dec', title: 'See the light reach the clouds', items: [
    'Tap a point on the cloud map for a new side view. It shows you on your hill, the curve of the earth, and the low, mid and high cloud forecast towards the sun and away from it.',
    'The sunlight is drawn as a straight line to the cloud above you. Clouds the sun can reach glow gold or rose. Clouds it can\'t reach stay grey.',
    'Drag the new time slider under the picture, minute by minute around sunset or sunrise. The sun sinks, the glow moves through the cloud, and the beam on the map follows.',
  ] },
  { v: '7.9.9', date: '9 Dec', title: 'Cloud map: quicker, with a sunlight beam', items: [
    'The cloud map asks for cloud in smaller pieces, four at a time, and downloads a quarter less. Each part of the map arrives sooner.',
    'It now loads ahead for the session you\'re looking at as well as home, so the map is ready wherever it opens.',
    'The light path is now a soft beam of sunlight fanning towards the sun. It\'s gold where the light gets through and red where cloud blocks it.',
    'The card now has a side view of the light\'s path. It shows the ray dipping under the horizon to reach the cloud above you, the low, mid and high cloud along the way, and a red dot where the light gets stopped.',
  ] },
  { v: '7.9.8', date: '9 Dec', title: 'Light path on the cloud map', items: [
    'Tap a point on the cloud map to see the light path. It\'s the route sunlight takes under the horizon to reach the cloud above you at sunrise or sunset.',
    'The line runs towards the sun. Gold means the light gets through, red means cloud is in the way. The dashed ring shows how far away high cloud still shows on your horizon, about 340 km.',
    'The card tells you when high and mid cloud above you should light up, to the minute. If something will stop it, the card says what and how far out, whether it\'s low cloud 200 km west or simply the sun dropping too far.',
  ] },
  { v: '7.9.7', date: '8 Dec', title: 'A proper link preview', items: [
    'Sharing the Tidelight link in Messages, WhatsApp or Facebook now shows the app icon, a sun setting over the sea, with a short description. Before, it showed a cropped bit of the logo.',
  ] },
  { v: '7.9.6', date: '7 Dec', title: 'A faster cloud map', items: [
    'The cloud map shows a rough picture almost straight away, then sharpens as the detail arrives.',
    'It remembers the cloud for an hour, even after you close the app. Opening it again is instant.',
    'While you\'re on the Forecast page, it quietly loads the cloud around home in the background. It\'s usually ready by the time you tap Cloud map.',
  ] },
  { v: '7.9.5', date: '7 Dec', title: 'Storm scores tuned on real storm nights', items: [
    'The storm score has been checked against seven real lightning nights from 2021 to 2026, and twelve ordinary evenings.',
    'Victorian storms need much less energy than the old score assumed, so real storm days now score higher. Quiet evenings still score close to zero.',
    'Storms keep going for a few hours after the afternoon build-up, and that\'s often when the lightning is best. The evening and after-dark hours now carry that on, instead of dropping off when the energy fades.',
  ] },
  { v: '7.9.4', date: '6 Dec', title: 'Temperatures in the plan', items: [
    'Each step of a session\'s plan now shows the temperature at the spot, from blue hour to golden hour. You\'ll know how cold it will be while you\'re out there and can dress for it.',
  ] },
  { v: '7.9.3', date: '6 Dec', title: 'An updated tour', items: [
    'How Tidelight works now covers the newer features. It has cards for the cloud map, Big seas and storms, and the four example spots. It also mentions shot ideas, Sky view\'s Milky Way and the sunrise and sunset filter.',
  ], tryIt: ['tour', 'Take the tour'] },
  { v: '7.9.2', date: '6 Dec', title: 'Example spots, and a steadier cloud map', items: [
    'Cloud on the map now stays pinned to the right place while you drag. Before, it could sit in the wrong spot until the new area finished loading.',
    'New users now start with four example spots, so there\'s something to see straight away: Cape Woolamai, Rainforest Gallery, Albert Park and The Pinnacle in the Grampians. Each shows off different features, with one of Tyson\'s photos. Keep the ones you like or remove them in Spots.',
    'Want to see them yourself? Spots has a link at the bottom to add the four examples. They stay on your phone and don\'t sync to your account unless you keep them.',
  ] },
  { v: '7.9.1', date: '6 Dec', title: 'Smoother cloud map', items: [
    'The cloud map no longer breaks into square blocks. It now reads cloud on each weather model\'s own grid and draws smooth curves between the points.',
    'It asks the weather service for fewer places at once and tries again if it\'s busy. Gaps fill in on their own instead of showing as blocks.',
  ] },
  { v: '7.9', date: '6 Dec', title: 'Cloud map', items: [
    'New cloud map. It shows low, mid and high cloud in three colours over a map you can zoom and drag, hour by hour for the next four days. Use it to find the clear gap, or high cloud over a clear horizon for colour.',
    'Drag the slider or press play to watch the cloud move. Ticks mark sunrise and sunset. Tap anywhere to see that point\'s cloud and the next 12 hours. Switch weather models top right.',
    'Under the day\'s title there\'s now a row of quick buttons: Right here, Cloud map, Storms and Big seas. The bar above the week is back to All, Sunrise and Sunset, so it all fits without scrolling.',
    'The cloud map is also in Tools.',
  ] },
  { v: '7.8', date: '6 Dec', title: 'Storms', items: [
    'New Storms button above the week. It shows where in Victoria storms are likely over the next few days, and which areas to drive to.',
    'Areas are ranked for evening light. Storms around sunset and lightning after dark come first, ahead of a midday downpour.',
    'Tap an area for the full breakdown. You get an hour-by-hour chart, which way the cells will drift, and the storm ingredients with real numbers. You can also see what each of the four weather models says.',
    'Storm alerts: a heads-up at 7pm when tomorrow looks strong, updates on the day if it moves or builds, and word if it fades. Set your own score under You, then Alerts.',
  ] },
  { v: '7.7.1', date: '5 Dec', title: 'A sharper Milky Way', items: [
    'The Milky Way photo in Sky view is now drawn by your phone\'s graphics chip at full screen resolution, so stars and dust lanes are much crisper. It\'s also smoother as you move the phone.',
    'It now uses the full-size photo, with more than twice the detail. Zoom in and you\'ll see single stars. It downloads once (about 4 MB) and then works offline.',
    'More of the faint outer glow now shows, and it starts at 70% strength. You can still change it under Layers.',
  ] },
  { v: '7.7', date: '5 Dec', title: 'The real Milky Way in Sky view', items: [
    'Sky view now shows an actual photo of the Milky Way over the camera, lined up with the real sky at whatever time you pick. You can see the dust lanes, star clouds and the Magellanic Clouds where they\'ll be.',
    'It\'s see-through, so you can line it up with your foreground. Change how strong it is under Layers, or switch back to the drawn version.',
    'Open Sky view once while you have reception. The photo is then saved on your phone for dark sites with no signal.',
    'Milky Way photo: ESO/S. Brunier.',
  ] },
  { v: '7.6', date: '1 Dec', title: 'Ideas for this light', items: [
    'Each session\'s briefing now suggests two or three shots to try in those conditions, to get you past the shot you\'d normally plan.',
    'They come from the weather, tide and moon: mirror reflections on a still evening, the wash of the swell over rocks, the Belt of Venus behind you on a clear night, a moonrise in the blue hour, frost or river mist on a cold, still dawn, and more.',
    'Each one comes with a quick tip on settings or timing.',
  ] },
  { v: '7.5.2', date: '28 Nov', title: 'A calmer look, and a new icon', items: [
    'A new app icon: a caramel half sun on a blue-hour horizon, its light breaking up on the water. If you\'ve added Tidelight to your home screen, the new icon may only show after you remove it and add it again.',
    'The app\'s own buttons and labels are quieter now, so the light and your photos stay the brightest things on screen: sentence-case labels, no glow under buttons, and the band\'s markers no longer pulse.',
    'Liquid Glass stays where it helps (the header, tab bar and sheets). Buttons and chips are plain surfaces with a fine outline, in both dark and Daylight.',
  ] },
  { v: '7.5.1', date: '28 Nov', title: 'A tidy-up', items: [
    'A session\'s briefing now leads with the plan. The tools sit below it in two short rows: On location, and Share.',
    'Sunsets that score well now say "Worth the drive". "Worth the alarm" stays for sunrises.',
    'The key under the week folds away. Tap Key when you need it.',
    'How accurate is Tidelight? now shows the new colour score (from 7.3) on its own, with the older shoots beside it.',
    '"What if?" is now "Try other weather". Plus smaller fixes: "Updated just now", weekday names instead of "Tmrw", and Milky Way with capitals.',
    'The reasons behind each score read as plain sentences now, with fewer colons and semicolons.',
  ] },
  { v: '7.5', date: '28 Nov', title: 'Big seas', items: [
    'New for coastal spots: Big seas. Turn it on under Edit spot → Coast and tide, and Tidelight reads a few years of that spot\'s wave records to learn what a truly big swell looks like there.',
    'You\'ll get an alert up to 5 days before one of its top 6 swells of the year (or top 3, or 12), an update the evening before with the latest timing, and word if it fades.',
    'It\'s measured as wave power: height and the time between waves together, aimed at the way your coast faces. A swell that peaks in the dark says so, and how much is left at first light.',
    'Pick Big seas above the week to see the swell building, day by day, against the spot\'s top-6 line. Each spot also lists the past swells that would have alerted you, so you can check them against your own photos.',
    'Big seas are dangerous: stay well back from cliff edges and rock platforms, and check the Bureau of Meteorology\'s warnings before you go.',
  ] },
  { v: '7.4.2', date: '27 Nov', title: 'Only sunrises, or only sunsets', items: [
    'Sunrise and Sunset above the week now filter the whole day too: the light band, the main card and the list below show only that kind of session. All brings everything back.',
  ] },
  { v: '7.4.1', date: '27 Nov', title: 'Sunrise or sunset at a glance', items: [
    'New: All, Sunrise and Sunset buttons above the week. Pick Sunset to see each day\'s best sunset score, or Sunrise for the mornings.',
    'On All, each day\'s score now has a small mark showing whether it\'s a sunrise, sunset or night session.',
  ] },
  { v: '7.4', date: '26 Nov', title: 'Tuned on real skies', items: [
    'The sky data collected in 7.3.1 has been checked against testers\' rated sunsets, and two of the signals earned a place in the score.',
    'New: cloud depth. When the air is moist from about 4 to 9 km up, the cloud is a thick layer the light struggles through, even when the high-cloud number looks good. Both stormy duds that had this were caught.',
    'Softer: the check on cloud 200 to 350 km towards the sun. It would have marked down a rated 10 and a 7, so it now counts for half as much.',
    'Checked and left out for now: pressure trends, wind shifts and sunshine before sunset didn\'t tell good evenings from bad yet. Tidelight keeps collecting them, so they can be checked again as more ratings come in.',
  ] },
  { v: '7.3.1', date: '26 Nov', title: 'Learning why the sky lit up', items: [
    'For each sunrise or sunset you\'ve rated, Tidelight now quietly looks up more about the sky that evening: how moist the air was at each height (thin cirrus or a thick deck), whether pressure was rising behind a front, how much sun got through, haze, and the cloud on the horizon.',
    'It\'s saved with the shoot and used to test which of these really predict colour, before any of them change the score.',
  ] },
  { v: '7.3', date: '26 Nov', title: 'A smarter sunset score', items: [
    'The colour score has been rebuilt for sunrises and sunsets. Testers rated plenty of brilliant skies that it only gave 50 or less: it was marking down heavy high cloud and any chance of rain.',
    'Thin high cloud now counts as the best canvas, even when it covers the sky. A full mid-level deck scores well when there\'s a gap towards the sun to light it from below.',
    'New: it checks the cloud 200 to 350 km towards the sun as well, where the light that paints the clouds overhead comes from.',
    'New: smoke and haze from the air-quality forecast, plus humidity. Clean air means crisper colour.',
    'Rain is judged by how much is forecast, not the chance of a shower, and rain clearing around the light gets a boost.',
    'Checked against testers\' rated shoots: right calls went from 8 in 25 to 14, and great-colour evenings called Go from none to 6 in 10.',
  ] },
  { v: '7.2.2', date: '23 Nov', title: 'Smoother rain', items: [
    'The rain on the light bar now falls in one smooth, endless loop, instead of jumping back every second.',
  ] },
  { v: '7.2.1', date: '22 Nov', title: 'A tidier hat', items: [
    'In the Festive theme, the Santa hat on the big score no longer sits over the number.',
  ] },
  { v: '7.2', date: '23 Nov', title: 'Travellers, the Milky Way, and a festive touch', items: [
    'Spots in other time zones now just work. Each spot\'s sunrise, sunset, moon and light band use its own local time, so spots in Canada and Australia side by side both show correctly, wherever your phone is.',
    'The moon planner and Sky view use the time zone of the place you\'re looking at, and alerts keep to your quiet hours wherever you are.',
    'Sky view draws the Milky Way properly: brighter and wider where it really is, with the Great Rift and the Coalsack, and names for what to look for (star clouds, nebulae, the Southern Cross, the Magellanic Clouds, Cygnus and more). Turn the names off in Layers.',
    'Sky view\'s compass now knows magnetic north in North America, Europe and beyond, not just Australia and New Zealand.',
    'New Festive theme for the holidays: pine and gold, fairy lights, a little snow and a few Santa hats. You, Display.',
  ], tryIt: ['sky', 'Open Sky view'] },
  { v: '7.1.1', date: '20 Nov', title: 'Rate it while it\'s fresh', items: [
    'Tidelight now asks how the light was as soon as it\'s finished: 45 minutes after sunset, an hour after sunrise. Night shoots still wait for the morning.',
    'This one notification comes through even in quiet hours (never after 11pm). If you miss it, there\'s one reminder the next morning, then it leaves you be.',
    'In field mode, the rating appears right on the screen once the light\'s done. One tap and you\'re packing up.',
  ] },
  { v: '7.1', date: '19 Nov', title: 'How accurate is Tidelight?', items: [
    'The morning after a planned shoot, Tidelight asks how the light was. One tap: Epic, Good, Okay or Flat (More detail still has the 0 to 10 slider).',
    'Every shoot now keeps a record: the score when you planned, the last forecast, what the weather actually did, and your rating. Tap a shoot under Plans, History to see it.',
    'Each miss is checked against the real weather, so you can see whether the forecast was off or the score was.',
    'New in You: How accurate is Tidelight? How often it called it right, by kind of shoot, and whether your personal score is helping.',
    'Turn the morning-after notification on or off in You, Alerts.',
  ], tryIt: ['accuracy', 'See how accurate it is'] },
  { v: '7.0', date: '18 Nov', title: 'Under the hood', items: [
    'No new features this time: Tidelight has been reorganised and tested screen by screen, online, offline and on a slow connection.',
    'If something goes wrong on your phone, Tidelight now quietly tells Tyson what broke (just the error and the screen, never your spots or location), so you don\'t need to send screenshots.',
    'If an update ever fails to load, you\'ll see a Reload button instead of a blank screen.',
    'The whole app is saved for offline use as soon as an update arrives.',
    'Right here no longer calls a place inland just because it couldn\'t check without reception.',
  ] },
  { v: '6.14', date: '18 Nov', title: 'Steadier Sky view', items: [
    'Sky view no longer loses its direction or spins when you tip the phone up high toward the core or the moon.',
    'It now only trusts the compass when it\'s reliable, and holds steady on the gyro the rest of the time.',
  ], tryIt: ['sky', 'Open Sky view'] },
  { v: '6.13', date: '18 Nov', title: 'Welcome touch-ups', items: [
    'The light bar in the welcome and the tour now shows weather, the way it does on the Forecast page.',
    'Crew avatars no longer get clipped.',
  ], tryIt: ['tour', 'Take the tour'] },
  { v: '6.12', date: '18 Nov', title: 'Smoother, with a guided tour', items: [
    'Tabs slide in the direction you\'re moving, and each one remembers where you\'d scrolled to.',
    'A quick tour of how Tidelight works, in the welcome and any time from You.',
    'This What\'s new page.',
  ], tryIt: ['tour', 'Take the tour'] },
  { v: '6.11', date: '18 Nov', title: 'Sky view', items: [
    'Hold your phone up to see the sun\'s path, the moon and its phase, and the Milky Way drawn over the camera.',
    'Scrub the time or pick a date. Jump to sunset, dark, moonrise or when the core rises.',
    'Calibrate on the sun or moon, and save a snapshot with the paths drawn on.',
  ], tryIt: ['sky', 'Open Sky view'] },
  { v: '6.10', date: '18 Nov', title: 'Tide windows, a spot\'s year, share cards', items: [
    'Tide windows: when the tide is below or above the level you need this week, and which light sessions fall inside.',
    'Through the year on every spot: when the sun lines up with your view, Milky Way season, foggy months, and your keepers.',
    'Share card: a picture of any session to send or post.',
  ], tryIt: ['tide', 'Open tide windows'] },
  { v: '6.9', date: '18 Nov', title: 'Anywhere, and the moon planner', items: [
    'Right here works for anywhere: search a place or pin it on the map to plan a trip.',
    'Moon planner: when the full moon (or the sun) rises or sets right behind a landmark, over the next year.',
  ], tryIt: ['moon', 'Open the moon planner'] },
  { v: '6.8', date: '17 Nov', title: 'Daylight theme', items: [
    'A bright theme for reading in the sun, or match your phone (You, Display).',
    'Every score carries a go, maybe or skip mark.',
    'Glass loading placeholders.',
  ] },
  { v: '6.7', date: '17 Nov', title: 'Pictures where there were blanks', items: [
    'Briefings without a photo open on a horizon scene with the sun and cloud layers drawn in.',
    'Spot tiles with an icon for what you shoot there, and initials avatars for your crew.',
  ] },
  { v: '6.6', date: '17 Nov', title: 'Liquid Glass', items: [
    'A new look: a floating glass tab bar, glass buttons and sheets.',
    'The week strip shows each day\'s weather as an icon.',
  ] },
  { v: '6.5', date: '16 Nov', title: 'Right here', items: ['Scores and the week\'s forecast for wherever you\'re standing, no spot needed.'] },
  { v: '6.4', date: '16 Nov', title: 'Opens fast', items: ['The app opens straight away with your last forecast and refreshes in the background.'] },
];
export const hasNews = () => localStorage.getItem(SEEN_VERSION) !== APP_VERSION;
export function markNewsSeen() { try { localStorage.setItem(SEEN_VERSION, APP_VERSION); } catch {} }
export function openWhatsNew() {
  const seen = localStorage.getItem(SEEN_VERSION);
  const newer = v => !seen || v.localeCompare(seen, undefined, { numeric: true }) > 0;
  openSheet(`<p class="eyebrow here-eyebrow">For testers</p>
    <h2>What's new</h2>
    <p class="small muted">Version ${APP_VERSION}. Thanks for testing. Tell Tyson what works and what doesn't from You, Send feedback.</p>
    <div class="wn-list">${WHATS_NEW.map((u, i) => `<details class="wn-item ${newer(u.v) ? 'new' : ''}" ${i === 0 || (newer(u.v) && i < 3) ? 'open' : ''}>
      <summary><span class="wn-v num">${u.v}</span><span class="wn-t">${esc(u.title)}<small>${u.date}${newer(u.v) && seen ? ' · new since you last looked' : ''}</small></span></summary>
      <ul>${u.items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      ${u.tryIt ? `<button class="tool-chip" data-try="${u.tryIt[0]}">${esc(u.tryIt[1])}</button>` : ''}
    </details>`).join('')}</div>
    <div class="sheet-actions"><div class="row"><button class="btn primary" id="wnDone">Got it</button><button class="btn" id="wnFeedback">Send feedback</button></div></div>`);
  markNewsSeen();
  $('#wnDone').onclick = () => closeSheet();
  $('#wnFeedback').onclick = () => { closeSheet(); ui.youPage = 'feedback'; setTab('you'); if (ui.tab === 'you') { ui.youPage = 'feedback'; render(); } };
  $$('#sheetBody [data-try]').forEach(b => b.onclick = () => {
    const k = b.dataset.try;
    if (k === 'tour') return openTour();
    closeSheet();
    if (k === 'sky') openSkyAR({});
    else if (k === 'tide') openTideWindows();
    else if (k === 'moon') openAligner();
    else if (k === 'accuracy') openAccuracy();
  });
  const badge = $('.you-badge'); if (badge) badge.remove();
}
/* ================= how Tidelight works: the tour ================= */
export const TOUR = [
  { k: 'score', title: 'One score for the light', text: 'Tidelight reads the whole sky for every session: low, mid and high cloud, the horizon the light has to come through, whether the weather models agree, rain, wind, fog and the tide. Then it gives you one score. It scores fog, aurora, the Milky Way, storms and forest light too. Tap any score to see its working.' },
  { k: 'band', title: 'Your days, drawn as light', text: 'Each day is drawn as its light, from dark to golden hour, with your sessions marked on it. The week strip shows the best of each day and its weather. Filter it to sunrises or sunsets, and drag the light bar to read the cloud hour by hour.' },
  { k: 'cloud', title: 'See where the cloud sits', text: 'The cloud map shows the cloud as real cloud, with rain, hour by hour for four days. Switch low, mid and high cloud on and off to see each layer. Find the clear gap for stars, or high cloud over a clear horizon for colour. Tap anywhere for that spot\'s cloud. It\'s in the quick buttons under the day\'s title, and in Tools.' },
  { k: 'wild', title: 'Big seas and storms', text: 'Turn on Big seas for a coastal spot and you\'ll get an alert when the swell is one of the biggest of the year. Storms shows where in Victoria to head for storm cells and lightning, ranked for evening light. Both send a heads-up and tell you if it fades.' },
  { k: 'plan', title: 'Plan it, then go', text: 'Plan this shoot sets your alarm and leave time, builds a gear list, and opens field mode when you get there. Each session suggests shot ideas for its light. Your crew sees your plans, and alerts tell you when the light lines up.' },
  { k: 'learn', title: 'Rate it, and it learns', text: 'After a shoot, rate the light 0 to 10 and tap what made it or spoiled it. Tidelight tunes its scores to your taste and to each spot, so the more you rate, the sharper it gets.' },
  { k: 'tools', title: 'Tools for the field', text: 'Right here scores wherever you\'re standing, or anywhere you pin. Sky view shows the sun, moon and Milky Way through your camera. The moon planner, tide windows and exposure tools help you nail the shot.' },
  { k: 'examples', title: 'Four spots to explore', text: '' },
];
const examplesText = () => (S().spots.some(sp => sp.example)
  ? 'Cape Woolamai, Rainforest Gallery, Albert Park and The Pinnacle are loaded as examples, each showing off different features. Have a look, keep the ones you like, then add your own spots.'
  : 'Cape Woolamai, Rainforest Gallery, Albert Park and The Pinnacle are ready-made example spots, each showing off different features. Add them any time from the bottom of Spots.');
const tourText = c => (c.k === 'examples' ? examplesText() : c.text);
const WAVE_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 16c2 0 2-1.5 4-1.5S8 16 10 16s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5"/><path d="M3 12c1.5-4 5-7 9-7 2.5 0 4 1.5 4 3.5S14.5 11 13 11"/></svg>';
const BOLT_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L5 14h6l-1 8 8-12h-6z"/></svg>';
const TOUR_VIC = 'M4 4L24 11L48 13L65 38L100 64L124 83L144 100L168 92L191 94L224 98L242 94L261 103L272 130L338 162L329 165L298 175L265 179L235 198L205 218L203 235L187 218L168 209L154 206L141 198L131 191L113 211L98 223L76 211L61 202L28 200L4 187Z';
// Two sessions on the sample day, marked the way the Forecast page marks them: at sunrise and sunset.
export function demoMarks(w0) {
  const home = S().settings.home || { lat: -37.81, lon: 144.96 };
  const T = window.SunCalc ? window.SunCalc.getTimes(new Date((w0 + 12 * 3600) * 1000), home.lat, home.lon) : {};
  const pos = (d, fb) => (d instanceof Date && !isNaN(d) ? Math.max(4, Math.min(96, (d.getTime() / 1000 - w0) / 864)) : fb);
  return [[pos(T.sunrise, 12.5), 82], [pos(T.sunset, 70), 67]].map(([x, sc]) => `<span class="band-mark demo ${sc >= 75 ? 'hi' : sc >= 50 ? 'mid' : 'lo'}" style="left:${x.toFixed(1)}%" aria-hidden="true">${sc}</span>`).join('');
}
// The sample day for the band, in the light band's terms: real sky artwork, cloud, a shower mid-afternoon.
function demoBandDay(w0, marks) {
  const d = demoSkyDay(w0);
  const hours = d.hours.slice(0, 24).map(h => ({ t: h.t * 1000, low: (h.low ?? 0) / 100, mid: (h.mid ?? 0) / 100, high: (h.high ?? 0) / 100, rain: h.pp >= 60 ? 0.85 : 0 }));
  return { from: w0 * 1000, sunrise: marks.sunrise * 1000, sunset: marks.sunset * 1000, moon: null, hours };
}
const demoBand = (w0, b) => `<canvas class="band-cv" data-demo-band="${w0}" aria-hidden="true"></canvas>`;
// Start (or restart) the animation on any sample band on screen. Stops by itself once the band is gone.
let demoAnim = 0;
export function runDemoBands() {
  cancelAnimationFrame(demoAnim);
  const cvs = [...document.querySelectorAll('[data-demo-band]')];
  if (!cvs.length) return;
  loadBandArt().then(() => {
    const home = S().settings.home;
    const days = cvs.map(cv => { const w0 = +cv.dataset.demoBand; return demoBandDay(w0, lightBand(w0, home).marks); });
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || (S().settings.motion || 'full') === 'reduced';
    const t0 = performance.now();
    let last = 0;
    const tick = now => {
      if (!cvs.some(cv => cv.isConnected)) return;
      if (now - last > 50) { last = now; cvs.forEach((cv, i) => cv.isConnected && drawBand(cv, days[i], still ? 0 : (now - t0) / 1000)); }
      if (!still) demoAnim = requestAnimationFrame(tick);
    };
    demoAnim = requestAnimationFrame(tick);
  });
}
export function tourVisual(k) {
  const off = -new Date().getTimezoneOffset() * 60;
  if (k === 'score') return `<div class="tv-score"><div class="tv-num"><b class="num">82</b><span>${toneDot(82)}Worth the alarm</span></div>
    ${[['Cloud to catch colour', 92], ['Clear horizon', 86], ['Models agree', 78], ['Tide', 70]].map(([l, v]) => `<div class="tv-bar"><span>${l}</span><i style="--w:${v}%"></i></div>`).join('')}</div>`;
  if (k === 'band') {
    const w0 = day3am(Date.now() / 1000, off);
    const b = lightBand(w0, S().settings.home);
    return `<div class="tv-band"><div class="band">${demoBand(w0, b)}${demoMarks(w0)}</div>
      <div class="band-ticks">${[['6am', 12.5], ['Noon', 37.5], ['6pm', 62.5]].map(([l, x]) => `<span class="band-tick" style="left:${x}%">${l}</span>`).join('')}</div></div>`;
  }
  if (k === 'plan') return `<ol class="tv-plan">${[['4:40am', 'Alarm'], ['5:10am', 'Leave home, 35 min drive'], ['5:52am', 'Blue hour'], ['6:20am', 'Sunrise', 1]].map(([t, l, key]) => `<li class="${key ? 'key' : ''}"><b class="num">${t}</b><span>${l}</span></li>`).join('')}</ol>
    <div class="tv-chips"><span>Gear list</span><span>Field mode</span><span>${avatar('Sam', 20)}Crew</span></div>`;
  if (k === 'learn') return `<div class="tv-learn"><div class="tv-card"><b class="num">46</b><small>Before your ratings</small></div><span class="tv-arrow" aria-hidden="true">→</span><div class="tv-card warm"><b class="num">81</b><small>Tuned to you</small></div></div>
    <p class="tv-rated">You rated it <b>9/10</b> · <span>Great colour</span></p>`;
  if (k === 'cloud') {
    // real cloud artwork (the same sheets the cloud map uses): [layer, tile, x, y, width, opacity]
    const SHEET = { low: [360, 200, 6], mid: [420, 130, 6], high: [560, 110, 6] };
    const puff = (k, i, x, y, w, o) => { const [tw, th] = SHEET[k], h = w * th / tw; return `<svg x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" viewBox="${i * tw} 0 ${tw} ${th}" preserveAspectRatio="none" opacity="${o}"><image href="img/v8/cloud-${k}.webp?v=1" width="${tw * SHEET[k][2]}" height="${th}"/></svg>`; };
    return `<div class="tv-cloud"><svg viewBox="-8 -8 358 255" role="img" aria-label="Sample cloud map of Victoria: cloud over the west and the coast, a shower near Ballarat, clear skies in the north-east">
      <defs>
        <radialGradient id="tvc-p"><stop offset="0" stop-color="#F4F1F8" stop-opacity=".95"/><stop offset=".55" stop-color="#C9C3DA" stop-opacity=".55"/><stop offset="1" stop-color="#9A93B5" stop-opacity="0"/></radialGradient>
        <radialGradient id="tvc-r"><stop offset="0" stop-color="#6FC3FF" stop-opacity=".85"/><stop offset=".6" stop-color="#6E8BFF" stop-opacity=".45"/><stop offset="1" stop-color="#A061FF" stop-opacity="0"/></radialGradient>
        <linearGradient id="tvc-l" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="#1A2436"/><stop offset="1" stop-color="#0E1522"/></linearGradient>
        <filter id="tvc-b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="4"/></filter>
        <filter id="tvc-g" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.5"/></filter>
      </defs>
      <path d="${TOUR_VIC}" fill="url(#tvc-l)"/>
      <path d="${TOUR_VIC}" fill="none" stroke="#F0A962" stroke-width="3" opacity=".45" filter="url(#tvc-g)"/>
      <path d="${TOUR_VIC}" fill="none" stroke="#F0A962" stroke-width="1.1"/>
      ${puff('high', 1, 60, 60, 150, .85)}${puff('mid', 2, 70, 118, 120, .9)}${puff('low', 0, 34, 160, 90, .85)}
      ${puff('low', 3, 130, 210, 130, .9)}${puff('low', 4, 215, 215, 110, .8)}${puff('mid', 4, 292, 186, 110, .8)}${puff('high', 3, 175, 110, 120, .55)}
      <ellipse cx="128" cy="158" rx="20" ry="14" fill="url(#tvc-r)" filter="url(#tvc-b)"/>
      <g fill="#F2EEE8" font-family="Manrope, sans-serif" font-size="11" font-weight="700" style="paint-order: stroke; stroke: rgba(8,12,22,.9); stroke-width: 3px">
        <circle cx="152" cy="176" r="2.6"/><text x="158" y="180">Melbourne</text><circle cx="131" cy="160" r="2.4"/><text x="80" y="150">Ballarat</text></g>
    </svg><div class="tv-chips"><span><i style="background:#E9E4F2"></i>Cloud</span><span><i style="background:#6FC3FF"></i>Rain</span></div></div>`;
  }
  if (k === 'wild') return `<div class="tv-wild">
      <div class="tv-alert">${WAVE_SVG}<span><b>Big seas Friday at Cape Woolamai</b><small>3.5 m at 13 s, among the biggest swells of the year</small></span></div>
      <div class="tv-alert">${BOLT_SVG}<span><b>Storms tomorrow in the Wimmera</b><small>Organised cells, 5pm to 11pm, lightning after dark</small></span></div></div>`;
  if (k === 'examples') return `<div class="tv-examples">${[['woolamai', 'Cape Woolamai'], ['rainforest', 'Rainforest Gallery'], ['albertpark', 'Albert Park'], ['grampians', 'The Pinnacle']].map(([f, n]) => `<span style="background-image:url('./img/examples/${f}.jpg?v=1')"><small>${n}</small></span>`).join('')}</div><p class="tv-credit">Photos: Tyson Waldron</p>`;
  const tools = [['Right here', PIN_ICON], ['Moon planner', G('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>')], ['Sky view', G('<path d="M3 17c4-9 14-9 18 0"/><circle cx="12" cy="9" r="1.6"/><path d="M6 6l.6 1.2M18 6l-.6 1.2"/>')],
    ['Tide windows', G('<path d="M3 12c3-4 6-4 9 0s6 4 9 0"/><path d="M3 17c3-4 6-4 9 0s6 4 9 0" opacity=".6"/>')], ['Alerts', G('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>')], ['Cloud map', G('<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M8.5 13.5a2.8 2.8 0 0 1 5.3-1.3 2.3 2.3 0 1 1 .9 4.3H9.3a1.6 1.6 0 0 1-.8-3z"/>')]];
  return `<div class="tv-tools">${tools.map(([l, ic]) => `<span>${ic}<small>${l}</small></span>`).join('')}</div>`;
}
// Standalone (from You or What's new), or as a step of the welcome.
export function openTour() {
  closeSheet();
  openWelcome({ tourOnly: true });
}
export function tourHtml(i, inWelcome) {
  const c = TOUR[i];
  return `<div class="tour" data-tour="${i}">
    <p class="eyebrow here-eyebrow">How Tidelight works · ${i + 1} of ${TOUR.length}</p>
    <div class="tour-visual">${tourVisual(c.k)}</div>
    <h1 class="page-title">${esc(c.title)}</h1>
    <p class="page-lede">${esc(tourText(c))}</p>
    <div class="tour-dots" aria-hidden="true">${TOUR.map((_, j) => `<i class="${j === i ? 'on' : ''}"></i>`).join('')}</div>
    <div class="wl-actions">
      <button class="btn primary" id="tourNext">${i < TOUR.length - 1 ? 'Next' : inWelcome ? 'Set up Tidelight' : 'Done'}</button>
      ${i > 0 ? '<button class="btn" id="tourBack">Back</button>' : ''}
    </div>
  </div>`;
}
export const WELCOMED = 'tidelight:welcomed';
export let welcome = null;   // { steps, i, picked, signedIn, returning }
export const isIosBrowser = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
export function maybeWelcome() {
  if (localStorage.getItem(WELCOMED) || S().spots.some(s => !s.example)) return;
  openWelcome();
}
export function openWelcome(opts = {}) {
  closeWelcome(false);
  const steps = opts.tourOnly ? ['tour'] : [...(isIosBrowser() ? ['install'] : []), 'intro', 'tour', 'home', 'spot', ...(isConfigured() ? ['account'] : []), 'done'];
  welcome = { steps, i: 0, picked: null, returning: false, tourI: 0, tourOnly: !!opts.tourOnly };
  const el = document.createElement('div');
  el.id = 'welcome';
  el.className = 'welcome';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Welcome to Tidelight');
  document.body.appendChild(el);
  document.body.classList.add('noscroll');
  drawWelcome();
}
export function closeWelcome(done = true) {
  if (done) { localStorage.setItem(WELCOMED, '1'); if (!welcome?.tourOnly) markNewsSeen(); }
  welcome = null;
  const el = $('#welcome');
  if (el) el.remove();
  if ($('#sheet').classList.contains('hidden') && !$('#field')) document.body.classList.remove('noscroll');
}
export function welcomeGo(step) {
  if (!welcome) return;
  welcome.i = typeof step === 'number' ? Math.max(0, Math.min(welcome.steps.length - 1, welcome.i + step)) : welcome.steps.indexOf(step);
  welcome.picked = null;
  drawWelcome();
  $('#welcome').scrollTop = 0;
}
export function drawWelcome() {
  const el = $('#welcome');
  if (!el || !welcome) return;
  const step = welcome.steps[welcome.i];
  const numbered = welcome.steps.filter(x => !['install', 'intro', 'tour', 'done'].includes(x));
  const n = numbered.indexOf(step);
  const top = `<div class="wl-top">
      <span class="wl-progress">${n >= 0 ? `Step ${n + 1} of ${numbered.length}` : ''}</span>
      ${welcome.tourOnly ? '<button class="link-btn" id="wlSkipAll">Close</button>' : step === 'tour' ? '<button class="link-btn" id="wlSkipTour">Skip the tour</button>' : step !== 'done' ? '<button class="link-btn" id="wlSkipAll">Skip setup</button>' : ''}
    </div>`;
  const results = id => `<div class="wl-results" id="${id}" hidden></div>`;
  const st = S();

  if (step === 'install') {
    el.innerHTML = `${top}
      <h1 class="page-title">Put Tidelight on your Home Screen first</h1>
      <p class="page-lede">It opens full screen, works without reception and can send alerts. Anything you set up here in Safari stays in Safari, so install it first and set up once.</p>
      <ol class="wl-steps">
        <li>Tap the Share button at the bottom of Safari.</li>
        <li>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
        <li>Open Tidelight from your Home Screen and set up there.</li>
      </ol>
      <div class="wl-actions"><button class="btn" id="wlNext">Set up here in Safari anyway</button></div>`;
  } else if (step === 'intro') {
    const offset = -new Date().getTimezoneOffset() * 60;
    const b = lightBand(day3am(Date.now() / 1000, offset), st.settings.home);
    el.innerHTML = `${top}
      <h1 class="page-title wl-hero">Know before the alarm</h1>
      <p class="page-lede">Tidelight scores sunrise, sunset, daytime and night sessions at your own spots, tells you when to leave, and explains why.</p>
      <figure class="band-wrap wl-band">
        <div class="band" role="img" aria-label="A day's light from dark through blue hour, golden hour and daylight, with cloud, a shower and a starry night">${demoBand(day3am(Date.now() / 1000, offset), b)}${demoMarks(day3am(Date.now() / 1000, offset))}</div>
        <div class="band-ticks" aria-hidden="true">${[['6am', 12.5], ['Noon', 37.5], ['6pm', 62.5], ['Midnight', 87.5]].map(([l, x]) => `<span class="band-tick" style="left:${x}%">${l}</span>`).join('')}</div>
      </figure>
      <p class="you-copy">Every day is drawn as its light, with your sessions marked on it. Setting up takes about a minute.</p>
      <div class="wl-actions">
        <button class="btn primary" id="wlNext">Show me how it works</button>
        ${isConfigured() ? '<button class="btn" id="wlHave">I already have an account</button>' : ''}
      </div>`;
  } else if (step === 'tour') {
    el.innerHTML = `${top}${tourHtml(welcome.tourI, !welcome.tourOnly)}`;
  } else if (step === 'home') {
    el.innerHTML = `${top}
      <h1 class="page-title">Where do you set out from?</h1>
      <p class="page-lede">Used to work out drive times and when to leave for each session.</p>
      <div class="wl-actions"><button class="btn primary" id="wlHere">Use where I am now</button></div>
      <form class="search" id="wlHomeSearch" role="search">
        <input type="search" id="wlHomeQ" placeholder="Or search for your town or suburb" autocomplete="off" enterkeyhint="search" aria-label="Search for your town or suburb">
        <button class="btn" type="submit">Search</button>
      </form>
      ${results('wlHomeRes')}
      ${st.settings.home ? `<p class="small muted">Home is already set. <button class="link-btn" id="wlNext">Keep it and continue</button></p>` : ''}
      <button class="link-btn wl-skip" id="wlSkip">Skip for now</button>`;
  } else if (step === 'spot') {
    const pk = welcome.picked;
    el.innerHTML = `${top}
      <h1 class="page-title">Add your first spot</h1>
      <p class="page-lede">A beach, lookout, waterfall or forest you already shoot. You can add the rest later.${S().spots.some(s => s.example) ? ' The four example spots stay until you remove them in Spots.' : ''}</p>
      ${pk ? `<form class="form" id="wlSpotForm">
          <label>Name<input name="name" required value="${esc(pk.name || '')}" placeholder="e.g. North jetty"></label>
          <fieldset><legend>What do you shoot here?</legend>
            <div class="checks">${HUNT_ORDER.map(k => `<label class="check"><input type="checkbox" name="hunt_${k}" ${k === 'colour' ? 'checked' : ''}> ${HUNT_LABEL[k]}</label>`).join('')}</div>
            <span class="hint">Colour is sunrise and sunset colour. Pick any others that suit the place.</span>
          </fieldset>
          <label class="check"><input type="checkbox" name="coastal"> It's on the coast (use tide and wave data)</label>
          <div class="wl-actions">
            <button class="btn primary" type="submit">Add this spot</button>
            <button class="btn" type="button" id="wlRepick">Choose a different place</button>
          </div>
        </form>` : `<form class="search" id="wlSpotSearch" role="search">
          <input type="search" id="wlSpotQ" placeholder="Search for a place, e.g. Cape Schanck" autocomplete="off" enterkeyhint="search" aria-label="Search for a place you shoot">
          <button class="btn primary" type="submit">Search</button>
        </form>
        ${results('wlSpotRes')}
        <div class="wl-actions"><button class="btn" id="wlSpotHere">I'm standing at it: use where I am</button></div>`}
      <button class="link-btn wl-skip" id="wlSkip">Skip for now</button>`;
  } else if (step === 'account') {
    const user = currentUser();
    el.innerHTML = `${top}
      <h1 class="page-title">${welcome.returning ? 'Sign in' : 'Keep it safe, and bring your crew'}</h1>
      <p class="page-lede">${welcome.returning ? 'Your spots, plans and settings will follow you onto this device.' : 'An account syncs your spots and plans between devices, turns on alerts, and lets you share plans with the people you shoot with. Optional.'}</p>
      ${user ? `<p class="you-copy">Signed in as <strong>${esc(user.email)}</strong>.</p>
        <form class="form" id="wlCrew">
          <div class="two"><label>Crew invite code, if you have one<input name="code" maxlength="6" autocapitalize="characters" placeholder="ABC123"></label><label>Your name in the crew<input name="me" maxlength="40" value="${esc((user.email || '').split('@')[0])}"></label></div>
          <div class="wl-actions"><button class="btn primary" type="submit">Continue</button></div>
        </form>` : `<form class="form" id="wlAuth">
          <label>Email<input type="email" name="email" autocomplete="email" required></label>
          <label>Password<span class="hint">At least 8 characters</span><input type="password" name="password" autocomplete="${welcome.returning ? 'current-password' : 'new-password'}" minlength="8" required></label>
          <div class="wl-actions">
            ${welcome.returning ? '<button class="btn primary" type="submit" value="signin">Sign in</button>' : '<button class="btn primary" type="submit" value="create">Create account</button><button class="btn" type="submit" value="signin">Sign in instead</button>'}
          </div>
        </form>
        <button class="link-btn wl-skip" id="wlSkip">${welcome.returning ? 'Back to setup' : 'Skip for now'}</button>`}`;
  } else {
    const spot = st.spots[0];
    el.innerHTML = `${top}
      <h1 class="page-title">${welcome.returning && spot ? 'Welcome back' : "You're set"}</h1>
      <p class="page-lede">${spot ? (welcome.returning ? `Your ${st.spots.length} spot${st.spots.length === 1 ? ' is' : 's are'} here.` : `${esc(spot.name)} is being scored now.`) : 'Add a spot from the Spots tab whenever you\'re ready.'}</p>
      <ul class="wl-tips">
        <li><strong>Forecast</strong> draws each day as its light, with your sessions marked on it. Tap one to see why it scored that way.</li>
        <li><strong>Plan this shoot</strong> gives you a leave time, a gear list to pack and field mode for when you arrive.</li>
        <li><strong>Rate sessions afterwards.</strong> Three keepers switch on a score that's personal to you.</li>
        ${currentUser() ? '<li><strong>Alerts</strong> tell you when a session is worth the alarm. Turn them on under You, in Alerts.</li>' : ''}
      </ul>
      <div class="wl-actions"><button class="btn primary" id="wlFinish">${spot ? 'Show me the forecast' : 'Go to Spots'}</button></div>
      <p class="small muted">Made by Tyson Waldron. See his work at <a href="https://tysonwaldron.com" target="_blank" rel="noopener">tysonwaldron.com</a>, and send feedback any time from the You tab.</p>`;
  }

  // ----- wiring -----
  const on = (id, fn) => { const b = $(`#${id}`, el); if (b) b.onclick = fn; };
  on('wlSkipAll', () => { closeWelcome(!welcome.tourOnly); if (!welcome) render(); });
  on('wlSkipTour', () => welcomeGo(1));
  if (step === 'tour') {
    const go = d => {
      const next = welcome.tourI + d;
      if (next >= TOUR.length) { if (welcome.tourOnly) closeWelcome(false); else { welcome.tourI = 0; welcomeGo(1); } return; }
      if (next < 0) return;
      welcome.tourI = next; drawWelcome();
    };
    on('tourNext', () => go(1));
    on('tourBack', () => go(-1));
    // swipe between cards
    const card = $('.tour', el);
    let sx = null;
    card.addEventListener('pointerdown', e => { sx = e.clientX; });
    card.addEventListener('pointerup', e => { if (sx == null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); });
  }
  on('wlNext', () => welcomeGo(1));
  on('wlSkip', () => { if (step === 'account' && welcome.returning) { welcome.returning = false; welcomeGo('home'); } else welcomeGo(1); });
  on('wlHave', () => { welcome.returning = true; welcomeGo('account'); });
  on('wlFinish', () => { const has = S().spots.length; closeWelcome(); for (const k in forecasts) delete forecasts[k]; setTab(has ? 'forecast' : 'spots'); });
  on('wlRepick', () => { welcome.picked = null; drawWelcome(); });

  const runSearch = async (inputId, resId, pick) => {
    const q = $(`#${inputId}`, el).value.trim(), box = $(`#${resId}`, el);
    if (q.length < 2) return;
    box.hidden = false; box.innerHTML = '<p class="small muted">Searching…</p>';
    try {
      const found2 = await searchPlaces(q, S().settings.home);
      if (!$(`#${resId}`)) return;
      box.innerHTML = found2.length ? found2.slice(0, 6).map((r, i) => `<button class="wl-result" data-i="${i}"><span>${esc(r.name)}</span><small>${esc(r.detail || '')}</small></button>`).join('')
        : '<p class="small muted">Nothing found. Try a nearby town or a simpler name.</p>';
      $$('[data-i]', box).forEach(b => b.onclick = () => pick(found2[Number(b.dataset.i)]));
    } catch { box.innerHTML = '<p class="small muted">The search didn\'t respond. Check your connection and try again.</p>'; }
  };
  const setHome = p => { update(s2 => { s2.settings.home = { lat: p.lat, lon: p.lon }; }); toast('Home set.'); welcomeGo(1); };
  on('wlHere', async () => { try { setHome(await getPosition()); } catch (e) { toast(e.message, 5000); } });
  const hs = $('#wlHomeSearch', el);
  if (hs) hs.onsubmit = ev => { ev.preventDefault(); runSearch('wlHomeQ', 'wlHomeRes', setHome); };
  const ss = $('#wlSpotSearch', el);
  if (ss) ss.onsubmit = ev => { ev.preventDefault(); runSearch('wlSpotQ', 'wlSpotRes', r => { welcome.picked = r; drawWelcome(); }); };
  on('wlSpotHere', async () => {
    try {
      const p = await getPosition();
      welcome.picked = { name: '', lat: p.lat, lon: p.lon };
      drawWelcome();
      placeName(p.lat, p.lon).then(nm => { const f = $('#wlSpotForm'); if (nm && f && !f.name.value) f.name.value = `Near ${nm}`; }).catch(() => {});
    } catch (e) { toast(e.message, 5000); }
  });
  const sf = $('#wlSpotForm', el);
  if (sf) sf.onsubmit = ev => {
    ev.preventDefault();
    const f = new FormData(sf), name = String(f.get('name') || '').trim();
    if (!name) return toast('Give the spot a name');
    const hunts = HUNT_ORDER.filter(k => f.get(`hunt_${k}`));
    const pk = welcome.picked;
    update(s2 => s2.spots.push({
      id: uid(), name, lat: pk.lat, lon: pk.lon, events: ['sunrise', 'sunset'], coastal: !!f.get('coastal'), tide: 'any',
      driveMin: '', facing: '', notes: '', photos: [], hunts: hunts.length ? hunts : ['colour'], fogMode: 'in',
    }));
    toast(`${name} added.`);
    welcomeGo(1);
  };
  const af = $('#wlAuth', el);
  if (af) af.onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(af), mode = ev.submitter?.value || (welcome.returning ? 'signin' : 'create');
    const btns = $$('button[type=submit]', af); btns.forEach(b => { b.disabled = true; });
    try {
      const email = String(f.get('email')).trim(), pw = String(f.get('password'));
      if (mode === 'create') await createAccount(email, pw); else await signInWithPassword(email, pw);
      await syncNow().catch(() => {});
      await loadCrew();
      if (!welcome) return;
      if (S().spots.length && welcome.returning) return welcomeGo('done');   // their data arrived: nothing more to set up
      if (welcome.returning) { welcome.returning = false; toast('Signed in. Nothing saved in this account yet, so let\'s set up.', 5000); return welcomeGo('home'); }
      drawWelcome();
    } catch (e) { toast(e.message, 6000); btns.forEach(b => { b.disabled = false; }); }
  };
  const cf = $('#wlCrew', el);
  if (cf) cf.onsubmit = async ev => {
    ev.preventDefault();
    const f = new FormData(cf), code = String(f.get('code') || '').trim();
    if (code) {
      try { const c = await joinCrew(code, String(f.get('me') || '').trim() || 'Me'); await loadCrew(); toast(`You've joined ${c.name}.`); }
      catch (e) { return toast(e.message, 6000); }
    }
    welcomeGo(1);
  };
  runDemoBands();
}
