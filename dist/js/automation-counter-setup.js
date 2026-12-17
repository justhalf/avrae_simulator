/** Prepare custom counters through Avrae before committing character assignments. */
export async function prepareAutomationCounters(app, character, records) {
    const setups = records.flatMap(record => record?.compendium?.setup?.counters ?? []);
    if (!setups.length) return {created: []};
    try {
        const engine = await app.getEngine();
        const result = await engine.prepareAutomationCounters({character, setups});
        if (!result.created.length) return {created: []};
        return result;
    } catch (error) {
        throw new Error(`Could not set up counters for ${character.name}. ${error.message ?? error}`, {cause: error});
    }
}
