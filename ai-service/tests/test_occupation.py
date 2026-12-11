import unittest
from pipeline.profession import Reader


class OccupationExtractionTests(unittest.TestCase):
    def setUp(self): self.reader = Reader()

    def test_common_roles_and_alternate_titles(self):
        cases = [
            ("I work as a software developer", "Software developer"),
            ("I am a Software Developer", "Software developer"),
            ("I'm a registered nurse at the city hospital", "Nurse"),
            ("I am an electrician", "Electrician"),
            ("I'm a pharmacist", "Pharmacist"),
            ("I'm a civil engineer", "Engineer"),
        ]
        for text, expected in cases:
            with self.subTest(text=text): self.assertIn(expected, self.reader.read(text)["professions"])

    def test_degree_context_is_not_mislabelled_as_employment(self):
        r = self.reader.read("I'm a software engineering student doing my BSSE")
        self.assertIn("Student", r["professions"])
        self.assertNotIn("Software engineer", r["professions"])

    def test_no_guess_from_personality_or_hobbies(self):
        for text in ("I love computers", "I enjoy helping people", "I am hardworking and ambitious", "I love cooking"):
            with self.subTest(text=text): self.assertEqual(self.reader.read(text)["professions"], [])

    def test_does_not_attribute_someone_elses_job_or_aspiration_to_user(self):
        cases = [
            ("My brother is a doctor", []),
            ("My friend works as a nurse", []),
            ("I want to become a software developer", []),
            ("My brother is a doctor and I am a student", ["Student"]),
        ]
        for text, expected in cases:
            with self.subTest(text=text): self.assertEqual(self.reader.read(text)["professions"], expected)

    def test_student_field_and_level(self):
        r = self.reader.read("I'm a 3rd year computer science student at FAST University.")
        self.assertEqual(r["occupations"][0]["field"], "Computer science")
        self.assertEqual(r["occupations"][0]["level"], "3rd year")


if __name__ == "__main__": unittest.main()
