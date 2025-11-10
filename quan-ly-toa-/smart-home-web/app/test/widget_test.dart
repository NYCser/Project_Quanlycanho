// This is a basic Flutter widget test.
//
// To perform an interaction with a widget in your test, use the WidgetTester
// utility in the flutter_test package. For example, you can send tap and scroll
// gestures. You can also use WidgetTester to find child widgets in the widget
// tree, read text, and verify that the values of widget properties are correct.

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ck/main.dart';
import 'package:ck/pages/login_page.dart';

void main() {
  testWidgets('SmartHome app smoke test', (WidgetTester tester) async {
    // Build our app and trigger a frame.
    await tester.pumpWidget(const SmartHomeApp());

    // Verify app starts with login page
    expect(find.byType(LoginPage), findsOneWidget);
    
    // Verify login form elements exist
    expect(find.byType(TextField), findsNWidgets(2)); // username & password fields
    expect(find.byType(ElevatedButton), findsOneWidget); // login button
    
    // Test empty fields validation
    await tester.tap(find.byType(ElevatedButton));
    await tester.pump();
    
    // Add more specific tests as needed
  });
}
