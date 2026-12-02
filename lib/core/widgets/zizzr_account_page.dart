import 'package:flutter/material.dart';

const zInk = Color(0xFF101820);
const zGreen = Color(0xFF15803D);
const zSurface = Color(0xFFF3F5F8);

class ZizzrAccountPage extends StatelessWidget {
  final String heading, subtitle;
  final List<Widget> children;
  const ZizzrAccountPage({
    super.key,
    required this.heading,
    required this.subtitle,
    required this.children,
  });
  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.white,
    appBar: AppBar(
      title: const Text(
        'zizzr',
        style: TextStyle(fontWeight: FontWeight.w900, color: zInk),
      ),
    ),
    body: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          const SizedBox(height: 16),
          Text(
            heading,
            style: const TextStyle(
              fontSize: 28,
              fontWeight: FontWeight.bold,
              color: zInk,
            ),
          ),
          const SizedBox(height: 8),
          Text(subtitle, style: const TextStyle(color: Colors.black54)),
          const SizedBox(height: 28),
          ...children,
        ],
      ),
    ),
  );
}

class ZizzrField extends StatefulWidget {
  final String label;
  final TextEditingController controller;
  final bool secret;
  final TextInputType keyboard;
  const ZizzrField({
    super.key,
    required this.label,
    required this.controller,
    this.secret = false,
    this.keyboard = TextInputType.text,
  });
  @override
  State<ZizzrField> createState() => _ZizzrFieldState();
}

class _ZizzrFieldState extends State<ZizzrField> {
  bool hidden = true;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 14),
    child: TextFormField(
      controller: widget.controller,
      keyboardType: widget.keyboard,
      obscureText: widget.secret && hidden,
      autocorrect: !widget.secret,
      enableSuggestions: !widget.secret,
      validator: (v) =>
          v == null || v.trim().isEmpty ? 'Vul dit veld in.' : null,
      decoration: InputDecoration(
        labelText: widget.label,
        filled: true,
        fillColor: zSurface,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(14)),
        suffixIcon: widget.secret
            ? IconButton(
                onPressed: () => setState(() => hidden = !hidden),
                icon: Icon(
                  hidden
                      ? Icons.visibility_outlined
                      : Icons.visibility_off_outlined,
                ),
              )
            : null,
      ),
    ),
  );
}

Widget zButton(String label, bool busy, VoidCallback action) => SizedBox(
  width: double.infinity,
  height: 52,
  child: FilledButton(
    style: FilledButton.styleFrom(
      backgroundColor: zInk,
      foregroundColor: Colors.white,
    ),
    onPressed: busy ? null : action,
    child: busy
        ? const SizedBox(
            width: 22,
            height: 22,
            child: CircularProgressIndicator(strokeWidth: 2),
          )
        : Text(label),
  ),
);
