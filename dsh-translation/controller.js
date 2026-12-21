function reasoningFragments(text, running, maxTextChars) {
    const result = [];
    const separator = /\r?\n(?:[\t ]*\r?\n)+/g;
    let start = 0;
    while(true){
        const match = separator.exec(text);
        let remaining = text.slice(start, match?.index ?? text.length);
        while(remaining.length > maxTextChars){
            let cut = maxTextChars;
            if (/[\uD800-\uDBFF]/.test(remaining.charAt(cut - 1))) cut -= 1;
            const whitespace = remaining.slice(0, cut).search(/\s+\S*$/);
            if (whitespace > 0) cut = whitespace;
            const source = remaining.slice(0, cut);
            remaining = remaining.slice(cut);
            const suffix = remaining.match(/^\s+/)?.[0] ?? '';
            remaining = remaining.slice(suffix.length);
            result.push({
                text: source,
                suffix,
                complete: true
            });
        }
        result.push({
            text: remaining,
            suffix: match?.[0] ?? '',
            complete: match !== null || !running
        });
        if (match === null) return result;
        start = match.index + match[0].length;
    }
}
class ReasoningTranslation {
    selection;
    maxTextChars;
    translate;
    publish;
    controller = new AbortController();
    cache = new Map();
    fragments = [];
    pending = false;
    failed = false;
    constructor(selection, maxTextChars, translate, publish){
        this.selection = selection;
        this.maxTextChars = maxTextChars;
        this.translate = translate;
        this.publish = publish;
    }
    update(text, running) {
        this.fragments = reasoningFragments(text, running, this.maxTextChars);
        this.emit();
        void this.run();
    }
    retry() {
        this.failed = false;
        void this.run();
    }
    dispose() {
        this.controller.abort();
    }
    isDisposed() {
        return this.controller.signal.aborted;
    }
    emit() {
        if (this.isDisposed()) return;
        const text = this.fragments.map((fragment)=>{
            const content = fragment.complete ? this.cache.get(fragment.text) ?? fragment.text : fragment.text;
            return content + fragment.suffix;
        }).join('');
        this.publish({
            text,
            pending: this.pending,
            failed: this.failed
        });
    }
    async run() {
        if (this.pending || this.failed || this.isDisposed()) return;
        let next = this.fragments.find((fragment)=>fragment.complete && fragment.text.trim() !== '' && !this.cache.has(fragment.text));
        if (next === undefined) return;
        this.pending = true;
        this.emit();
        try {
            while(next !== undefined){
                const translated = await this.translate({
                    ...this.selection,
                    text: next.text
                }, this.controller.signal);
                if (this.isDisposed()) return;
                this.cache.set(next.text, translated);
                this.emit();
                next = this.fragments.find((fragment)=>fragment.complete && fragment.text.trim() !== '' && !this.cache.has(fragment.text));
            }
        } catch (_error) {
            if (!this.isDisposed()) this.failed = true;
        } finally{
            this.pending = false;
            this.emit();
        }
    }
}
