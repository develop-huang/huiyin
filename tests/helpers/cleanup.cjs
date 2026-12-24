const stacks = new WeakMap();

// Release resources in reverse acquisition order, including on failed tests.
// Windows cannot remove a temporary SQLite directory while its DB is open.
module.exports = function cleanup(t, action) {
  let actions = stacks.get(t);
  if (!actions) {
    actions = [];
    stacks.set(t, actions);
    t.after(async () => {
      const errors = [];
      for (const close of actions.reverse()) {
        try { await close(); } catch (error) { errors.push(error); }
      }
      if (errors.length) throw new AggregateError(errors, 'Resource cleanup failed');
    });
  }
  actions.push(action);
};
