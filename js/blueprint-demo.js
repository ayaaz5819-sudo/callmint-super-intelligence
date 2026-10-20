/* Demo blueprint provider. Simple fill-in-the-blanks templates that run in the browser.
   NO AI is used here. To add real AI later, create another provider with the same
   generate(answers) shape and point app.js at it. isRealAI must stay false for this one. */
(function () {
  function list(s) {
    return s.split(/\n|,|;/).map(function (v) { return v.replace(/^[\s\-•*\d.)]+/, '').trim(); }).filter(Boolean);
  }
  var JOURNEY = {
    app: ['A person finds the app and sees what it does for them on the first screen.', 'They try it or sign up and finish the first useful action.', 'The app shows a clear result so they know it worked.', 'They return when the same problem comes up again.'],
    tool: ['A person hears about the tool and opens it with no setup.', 'They give it the input it needs, such as a file, a number or a short text.', 'The tool returns a result they can use straight away.', 'They save time and come back for the next job.'],
    game: ['A player opens the game and understands the goal in under a minute.', 'They play a first short round that teaches the main rule.', 'They win, lose or improve, and want one more go.', 'They share it or return to beat their last result.'],
    unsure: ['A person meets the idea and quickly sees why it matters to them.', 'They try the smallest useful version.', 'They get one clear result.', 'They come back, or tell us what was missing.']
  };
  function generate(a) {
    var f = list(a.features); if (!f.length) f = [a.features];
    var first = f.slice(0, 3), later = f.slice(3), steps = JOURNEY[a.kind] || JOURNEY.unsure;
    var feats = first.map(function (v) { return 'Version 1: ' + v; }).concat(later.map(function (v) { return 'Later: ' + v; }));
    return {
      source: 'demo',
      sections: [
        { title: 'Problem', items: ['Your starting belief: ' + a.problem, 'Who feels it most: ' + a.users, 'To test: how often it happens, what people do about it today, and what would make them switch.'] },
        { title: 'Target users', items: ['First group: ' + a.users, 'Narrow it: pick one specific kind of person inside this group and design version 1 only for them.', 'Write one sentence: “For ___, who struggle with ___, this ___ helps them ___.”'] },
        { title: 'First features', items: feats },
        { title: 'User journey', items: steps },
        { title: 'MVP scope', items: ['In version 1: ' + first.join('; '), 'Not yet: ' + (later.length ? later.join('; ') + '; ' : '') + 'accounts, payments and extra platforms.', 'Rule of thumb: if it does not help the first user get a first result, it waits.'] },
        { title: 'Roadmap (example timeline)', items: ['Weeks 1–2: sketch the screens for “' + first[0] + '” and show them to five people from your first group.', 'Weeks 3–4: build the smallest working version of that feature and try it yourself.', 'Weeks 5–8: put it in front of 10 real people, watch them use it and fix what confuses them.', 'After that: add the “Later” features one at a time, only if people ask for them.'] },
        { title: 'Validation steps', items: ['Talk to 10 people from your first group before building more.', 'Ask what they do today about this problem and what it costs them in time or money.', 'Show a rough mockup and ask whether they would use it this week.', 'Ask whether they would pay or pre-order, and write down the honest answer.', 'Simple rule of thumb: if fewer than 3 of 10 say yes, change the idea or the audience before building.'] }
      ]
    };
  }
  window.BlueprintProvider = { name: 'demo-templates', isRealAI: false, generate: generate };
})();